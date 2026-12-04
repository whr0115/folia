#!/usr/bin/env python3
# push_to_github.py —— 把本目录内容一次性推到 GitHub 仓库（清空后替换，保留 commit 历史）
#
# 用法：
#   export GH_TOKEN='有写权限的 token'      # classic PAT 勾选 repo，或 fine-grained PAT 的 Contents: Read and write
#   python3 push_to_github.py                # 默认 whr0115/folia
#   python3 push_to_github.py --owner xxx --repo yyy --private
#
# 行为：
#   - 仓库不存在：新建（默认 public），推一个初始 commit
#   - 仓库存在：清空根目录全部文件，推一个全新 commit（parent 指向原 HEAD，历史保留可回滚）
#   - 只上传本目录下的文本文件；排除本脚本自身与 *.zip
#   - 认证走 http.extraheader，token 不出现在 URL 与日志里
#
# 依赖：git >= 2.30、python3、网络可访问 github.com / api.github.com

import os, sys, json, base64, shutil, argparse, subprocess, urllib.request, urllib.error
from pathlib import Path

def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument('--owner', default='whr0115')
    p.add_argument('--repo', default='folia')
    p.add_argument('--private', action='store_true')
    p.add_argument('--source', default=str(Path(__file__).resolve().parent))
    p.add_argument('--branch', default='main')
    return p.parse_args()

A = parse_args()
TOKEN = os.environ.get('GH_TOKEN', '').strip()
if not TOKEN:
    sys.exit('缺少 GH_TOKEN 环境变量。先 export GH_TOKEN=... （需要 Contents 写权限）')
OWNER, REPO, BRANCH = A.owner, A.repo, A.branch
ROOT = Path(A.source).resolve()
API = 'https://api.github.com'
AUTH = base64.b64encode(('x-access-token:' + TOKEN).encode()).decode()
HEADERS = {
    'Authorization': 'Bearer ' + TOKEN,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'folia-source-sync',
}

def api(method, path, body=None):
    data = json.dumps(body, ensure_ascii=False).encode('utf-8') if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        **HEADERS, **({'Content-Type': 'application/json; charset=utf-8'} if data else {})})
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        try: b = json.loads(e.read() or b'{}')
        except Exception: b = {}
        return e.code, b

def hide(text):
    return text.replace(TOKEN, '[REDACTED]').replace(AUTH, '[REDACTED-B64]')

# ---------- 1. 验证连接 ----------
s, me = api('GET', '/user')
if s != 200:
    sys.exit('连接失败 GET /user -> %s %s' % (s, hide(str(me))))
print('已连接 GitHub，认证用户：' + str(me.get('login')))

# ---------- 2. 检查 / 新建仓库 ----------
s, repo = api('GET', '/repos/%s/%s' % (OWNER, REPO))
created = False
if s == 404:
    payload = {'name': REPO, 'private': A.private, 'auto_init': False,
               'description': 'Folia 0.7.29.1 源码改动包（P0/P1 性能优化 + 低版本 WebView 兼容）'}
    s, repo = api('POST', '/user/repos', payload)
    if s not in (200, 201):
        sys.exit('新建仓库失败 -> %s %s（需要 token 具备创建仓库权限）' % (s, hide(str(repo))))
    created = True
    print('仓库不存在，已新建：' + repo['html_url'] + (' (private)' if repo['private'] else ' (public)'))
elif s != 200:
    sys.exit('读取仓库失败 -> %s %s' % (s, hide(str(repo))))
else:
    print('仓库已存在：' + repo['html_url'] + (' (private)' if repo['private'] else ' (public)'))

BRANCH = repo.get('default_branch') or BRANCH
URL = 'https://github.com/%s/%s.git' % (OWNER, REPO)
EXTRA = 'http.extraheader=AUTHORIZATION: basic ' + AUTH
WORK = ROOT.parent / ('.git_push_' + REPO)

# ---------- 3. 裸浅克隆（不下载任何 blob） ----------
if WORK.exists(): shutil.rmtree(WORK)
def git(*args, cwd=WORK, stdin=None, check=True):
    r = subprocess.run(['git', '-c', 'safe.directory=*', '-c', EXTRA, *args],
                       cwd=str(cwd), input=stdin, capture_output=True, text=True)
    if check and r.returncode != 0:
        sys.exit('git 命令失败: %s\n%s' % (' '.join(args[:4]), hide(r.stdout + r.stderr)[:800]))
    return r

parent = None
if created:
    WORK.mkdir(parents=True)
    git('init', '--bare', str(WORK))
    git('remote', 'add', 'origin', URL)
    print('空仓库：创建初始 commit')
else:
    r = git('clone', '--bare', '--depth=1', '--filter=blob:none', URL, str(WORK), cwd=ROOT.parent)
    parent = git('rev-parse', 'HEAD').stdout.strip()
    print('原 HEAD = ' + parent + '（历史保留，可回滚）')

# ---------- 4. 收集本地文件并构造全新 tree ----------
# 跳过隐藏目录（__pycache__、.git 等）与二进制文件；其余文本文件全部上传，
# 包括本脚本自身（它是纯文本，不含任何凭证）。
files = sorted(p for p in ROOT.rglob('*') if p.is_file()
               and not any(part.startswith('.') for part in p.relative_to(ROOT).parts)
               and p.suffix.lower() not in ('.zip', '.pyc', '.so', '.apk', '.png', '.jpg', '.onnx'))
if not files:
    sys.exit('目录里没有可上传的文件：' + str(ROOT))
rels = [p.relative_to(ROOT).as_posix() for p in files]
for p in files:
    try: p.read_bytes().decode('utf-8')
    except UnicodeDecodeError:
        sys.exit('非 UTF-8 文本文件，需改用 blob API：' + str(p))
print('本地文件 = %d 个 / %d 字节' % (len(files), sum(p.stat().st_size for p in files)))

shas = git('hash-object', '-w', '--stdin-paths',
           stdin='\n'.join(str(p) for p in files) + '\n').stdout.strip().splitlines()
assert len(shas) == len(files)
git('read-tree', '--empty')
git('update-index', '--index-info',
    stdin=''.join('100644 %s\t%s\n' % (s, rel) for s, rel in zip(shas, rels)))
tree = git('write-tree').stdout.strip()

msg = ('清空仓库并上传 Folia 0.7.29.1 源码改动包\n\n'
       '- changed/: 改动/新增源码文件，按原路径覆盖\n'
       '- original/: 对应原文件，供 diff 与回退\n'
       '- 删除清单.txt / 自测结果.txt / README.md\n'
       '- P0-1 模组整体移除、P0-2 i18n 惰性加载、P0-3 release 关调试、P0-4 注册表 lazy\n'
       '- P1 默认 1x 分辨率 + 30/24 滞回帧率；WebView 门槛 100 -> 87 + ES5 兼容层')
args = ['-c', 'user.name=' + OWNER, '-c', 'user.email=' + OWNER + '@users.noreply.github.com',
        'commit-tree', tree]
if parent: args += ['-p', parent]
args += ['-m', msg]
commit = git(*args).stdout.strip()

# ---------- 5. push ----------
r = git('push', 'origin', '%s:refs/heads/%s' % (commit, BRANCH), check=False)
print(hide((r.stdout + r.stderr).strip())[:600])
if r.returncode != 0:
    sys.exit('push 被拒绝（403 通常是 token 缺少 Contents: Read and write 权限）')
if created:
    api('PATCH', '/repos/%s/%s' % (OWNER, REPO), {'default_branch': BRANCH})

# ---------- 6. 验证 ----------
s, ref = api('GET', '/repos/%s/%s/git/ref/heads/%s' % (OWNER, REPO, BRANCH))
s2, tr = api('GET', '/repos/%s/%s/git/trees/%s?recursive=1' % (OWNER, REPO, commit))
remote = sorted(e['path'] for e in tr.get('tree', []) if e['type'] == 'blob')
print('\n完成：' + repo['html_url'])
print('  远端 HEAD : ' + ref.get('object', {}).get('sha', '?'))
print('  文件数    : %d（本地 %d）一致 = %s' % (len(remote), len(rels), remote == rels))
print('  根目录    : ' + ', '.join(sorted(set(f.split('/')[0] for f in remote))))
if parent: print('  回滚点    : ' + parent)
shutil.rmtree(WORK, ignore_errors=True)
