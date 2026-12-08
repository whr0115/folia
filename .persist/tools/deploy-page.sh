#!/usr/bin/env bash
# 将 .persist 中最新的（或指定路径的）APK 发布到下载页
# 用法: bash /workspace/folia/.persist/tools/deploy-page.sh [APK绝对路径]
set -euo pipefail

REPO=/workspace
PERSIST="$REPO/.persist"
TOOLS="$PERSIST/tools"
TEMPLATE="$TOOLS/page-template.html"
SITE_ID=$(cat "$TOOLS/site-id.txt")
CLI=/data/user/plugins/trae-remote-official/deployment/0.0.43/skills/deployment/scripts/trae-deploy
PREP=/data/user/plugins/trae-remote-official/deployment/0.0.43/skills/deployment/scripts/prepare-static-function.mjs

APK=${1:-$(ls -t "$PERSIST"/folia-*-release-signed.apk | head -1)}
BASE=$(basename "$APK")
VERSION=$(printf '%s' "$BASE" | sed -E 's/^folia-(.+)-[0-9a-f]+-release-signed\.apk$/\1/')
COMMIT=$(printf '%s' "$BASE" | sed -E 's/^folia-.+?-([0-9a-f]+)-release-signed\.apk$/\1/')
SIZE_MB=$(python3 -c "import os;print(f'{os.path.getsize(\"$APK\")/1048576:.1f}')")
SIZE_BYTES=$(stat -c %s "$APK")
SHA=$(sha256sum "$APK" | awk '{print $1}')
DATE=$(date +%F)
NOTE=$(git -C "$REPO" log -1 --pretty=%s | sed -E 's/^(fix|feat|chore|refactor|perf):[[:space:]]*//')
CHANGELOG_HTML=$(python3 - "$PERSIST/changelog.json" <<'PY'
import sys,json,os,html
items=[]
if os.path.exists(sys.argv[1]):
    try:
        with open(sys.argv[1],encoding='utf-8') as f: items=json.load(f)
    except Exception: items=[]
rows=[]
for x in items:
    v=html.escape(str(x.get('version','')))
    c=html.escape(str(x.get('commit','')))
    d=html.escape(str(x.get('date','')))
    n=html.escape(str(x.get('note','')))
    rows.append(f'<div class="logitem"><div class="loghead"><b>v{v} · {c}</b><span>{d}</span></div><p>{n}</p></div>')
print('\n'.join(rows))
PY
)

SRC=$(mktemp -d /tmp/trae-deploy.XXXXXX)
mkdir -p "$SRC/public"
python3 - "$TEMPLATE" "$SRC/public/index.html" "$VERSION" "$COMMIT" "$SHA" "$BASE" "$SIZE_MB" "$NOTE" "$DATE" "$CHANGELOG_HTML" <<'PY'
import sys
tpl,out,ver,build,sha,name,size,note,date,changelog=sys.argv[1:11]
s=open(tpl,encoding='utf-8').read()
for k,v in {'{{VERSION}}':ver,'{{BUILD}}':build,'{{SHA256}}':sha,'{{APK_NAME}}':name,'{{SIZE_MB}}':size,'{{NOTE}}':note,'{{DATE}}':date,'{{CHANGELOG_HTML}}':changelog}.items():
    s=s.replace(k,v)
open(out,'w',encoding='utf-8').write(s)
PY
cp "$REPO/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" "$SRC/public/icon.png"
cp "$APK" "$SRC/public/"

PREP_OUT=$(node "$PREP" --source-dir "$SRC")
FUNC_DIR=$(printf '%s' "$PREP_OUT" | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["source_dir"])')
EXEC_CFG=$(printf '%s' "$PREP_OUT" | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["execution_config"])')
cleanup(){ rm -rf "$SRC" "$FUNC_DIR"; }
trap cleanup EXIT

ACTIVE=$(sh "$CLI" deployments list --site-id "$SITE_ID" 2>/dev/null | python3 -c 'import sys,json;print(sum(1 for i in json.load(sys.stdin)["data"]["items"] if i.get("status") not in (9,10,11)))')
if [ "$ACTIVE" != "0" ]; then echo "[deploy] 站点有进行中的部署，已停止"; exit 1; fi

CREATE=$(sh "$CLI" deployments create --site-id "$SITE_ID" \
  --title "Folia $VERSION 构建 $COMMIT APK 下载页" \
  --description "Folia Android 安装包下载页，版本 $VERSION，构建 $COMMIT；源码仓库 github.com/whr0115/folia，应用目录 android；分发 $BASE。" \
  --type function-web --source-dir "$FUNC_DIR" --execution-config "$EXEC_CFG" \
  --app-tags 167,289 2>/dev/null)
DEP=$(printf '%s' "$CREATE" | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["deployment_id"])')

WAIT=$(sh "$CLI" deployments wait --deployment-id "$DEP" --timeout-seconds 600 2>/dev/null)
STATUS=$(printf '%s' "$WAIT" | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["deployment"]["status"])')
HOST=$(sh "$CLI" sites get --site-id "$SITE_ID" 2>/dev/null | python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["site_config"]["hostname"])')

echo "STATUS=$STATUS"
echo "DEPLOYMENT_ID=$DEP"
echo "SITE_ID=$SITE_ID"
echo "URL=https://$HOST"
echo "APK_URL=https://$HOST/$BASE"
echo "VERSION=$VERSION"
echo "COMMIT=$COMMIT"
echo "SIZE_BYTES=$SIZE_BYTES"
echo "SIZE_MB=$SIZE_MB"
echo "SHA256=$SHA"
[ "$STATUS" = "9" ] || exit 2
