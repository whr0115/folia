#!/usr/bin/env bash
# Folia APK 一键构建：拉取最新源码 → cap sync → assembleRelease（自动签名）
# 用法: bash /workspace/folia/.persist/tools/build.sh
set -euo pipefail

REPO=/workspace
PERSIST="$REPO/.persist"
BUILD_HOME=/root/.folia-build
JDK=/opt/jdk-21
SDK=/opt/android-sdk
GRADLE_BIN=${GRADLE_BIN:-/root/.local/share/mise/installs/gradle/8.14/gradle-8.14.6/bin/gradle}

export ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK"
export GRADLE_USER_HOME="$BUILD_HOME/gradle"
export JAVA_HOME="$JDK"
mkdir -p "$BUILD_HOME" "$PERSIST"

# 代理（沙箱内固定端口）
export HTTP_PROXY=${HTTP_PROXY:-http://127.0.0.1:18080}
export HTTPS_PROXY=${HTTPS_PROXY:-http://127.0.0.1:18080}
export http_proxy=${http_proxy:-$HTTP_PROXY}
export https_proxy=${https_proxy:-$HTTPS_PROXY}

# ---- 环境自举（只在缺失时执行） ----
if [ ! -x "$JDK/bin/java" ]; then
  echo "[env] 安装 JDK 21 ..."
  curl -sSL -o /tmp/jdk21.tar.gz "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse"
  tar -xzf /tmp/jdk21.tar.gz -C /opt
  ln -sfn "$(ls -d /opt/jdk-21* | head -1)" "$JDK"
fi
if [ ! -d "$SDK/platforms/android-37.0" ] || [ ! -d "$SDK/build-tools/35.0.0" ]; then
  echo "[env] 安装 Android SDK 组件 ..."
  if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
    curl -sSL -o /tmp/cmdtools.zip "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
    mkdir -p "$SDK/cmdline-tools"
    rm -rf "$SDK/cmdline-tools-tmp"
    unzip -q -o /tmp/cmdtools.zip -d "$SDK/cmdline-tools-tmp"
    mv "$SDK/cmdline-tools-tmp/cmdline-tools" "$SDK/cmdline-tools/latest"
    rmdir "$SDK/cmdline-tools-tmp"
  fi
  (yes 2>/dev/null | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --licenses >/dev/null 2>&1) || true
  (yes 2>/dev/null | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" platform-tools "platforms;android-37.0" "build-tools;35.0.0" "ndk;29.0.14206865" >/dev/null) || true
fi
if [ ! -f "$BUILD_HOME/gradle/gradle.properties" ]; then
  mkdir -p "$BUILD_HOME/gradle"
  cat > "$BUILD_HOME/gradle/gradle.properties" <<EOF
systemProp.http.proxyHost=127.0.0.1
systemProp.http.proxyPort=18080
systemProp.https.proxyHost=127.0.0.1
systemProp.https.proxyPort=18080
systemProp.http.nonProxyHosts=localhost|127.0.0.1|*.local

android.defaults.buildfeatures.buildconfig=true
EOF
fi

# 固定签名密钥（.persist 持久化；丢了会换签名，需提醒）
if [ ! -f "$PERSIST/folia.jks" ]; then
  echo "[warn] .persist/folia.jks 不存在，重新生成（APK 签名会变）"
  "$JDK/bin/keytool" -genkeypair -keystore "$PERSIST/folia.jks" \
    -storepass folia123 -keypass folia123 -alias folia \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Folia, OU=Build, O=Folia, L=Unknown, ST=Unknown, C=CN" >/dev/null 2>&1
fi
cat > "$REPO/android/keystore.properties" <<EOF
storeFile=../../.persist/folia.jks
storePassword=folia123
keyAlias=folia
keyPassword=folia123
EOF

# ---- 拉最新源码 ----
if [ ! -d "$REPO/.git" ]; then
  echo "[repo] clone ..."
  git clone -q --depth 1 https://github.com/whr0115/folia.git "$REPO"
fi
cd "$REPO"
OLD_LOCK=$(sha256sum package-lock.json | awk '{print $1}')
git fetch -q --depth 1 origin main
git checkout -q -B main FETCH_HEAD
NEW_LOCK=$(sha256sum package-lock.json | awk '{print $1}')

# ---- 仓库无更新则直接退出，不重复打包 ----
HEAD=$(git rev-parse --short HEAD)
LAST=$(python3 -c "import json;print(json.load(open('$PERSIST/version.json'))['commit'])" 2>/dev/null || true)
if [ -n "$LAST" ] && [ "$HEAD" = "$LAST" ]; then
  echo "NO_UPDATE"
  echo "COMMIT=$HEAD"
  echo "VERSION=$(python3 -c "import json;print(json.load(open('$PERSIST/version.json'))['version'])" 2>/dev/null)"
  exit 0
fi
echo "[repo] $HEAD $(git log -1 --pretty=%s)"

if [ "$OLD_LOCK" != "$NEW_LOCK" ] || [ ! -d node_modules ]; then
  echo "[deps] package-lock 变化或 node_modules 缺失，执行 npm ci ..."
  npm ci --no-audit --no-fund >/dev/null 2>&1
fi

# ---- 版本号递增（A.B.C.D 的第 4 段；只作用于本次构建，结束后还原 package.json）----
ORIG_PKG="$BUILD_HOME/package.json.orig"
cp "$REPO/package.json" "$ORIG_PKG"
restore_pkg(){ [ -f "$ORIG_PKG" ] && cp "$ORIG_PKG" "$REPO/package.json"; }
trap restore_pkg EXIT
BASE_VERSION=$(python3 -c "import json;print(json.load(open('package.json'))['version'])")
NEW_VERSION=$(python3 - "$BASE_VERSION" "$PERSIST/version.json" <<'PY'
import sys,json,re,os
base,state=sys.argv[1],sys.argv[2]
def k(v):
    p=[int(x) for x in re.findall(r'\d+',v)[:4]]
    while len(p)<4:p.append(0)
    return tuple(p)
last=None
if os.path.exists(state):
    try:last=json.load(open(state)).get('version')
    except Exception:last=None
if last and k(base)<=k(last):
    p=list(k(last));p[3]+=1;new='.'.join(map(str,p))
elif last is None:
    p=list(k(base));p[3]+=1;new='.'.join(map(str,p))
else:
    new=base
print(new)
PY
)
python3 - "$NEW_VERSION" <<'PY'
import json,sys
p='package.json';v=sys.argv[1]
d=json.load(open(p))
d['version']=v
if 'displayVersion' in d: d['displayVersion']=v
if 'androidVersionCode' in d:
    try: d['androidVersionCode']=int(d['androidVersionCode'])+1
    except Exception: pass
json.dump(d,open(p,'w',encoding='utf-8'),ensure_ascii=False,indent=2)
open(p,'a').write('\n')
PY
echo "[version] $BASE_VERSION -> $NEW_VERSION"

echo "[web] cap sync android ..."
npm run cap:sync:android > "$BUILD_HOME/capsync.log" 2>&1

echo "[gradle] assembleRelease ..."
cd "$REPO/android"
if [ ! -x "$GRADLE_BIN" ]; then
  GRADLE_BIN=$(command -v gradle || true)
fi
if [ -z "${GRADLE_BIN:-}" ] || [ ! -x "$GRADLE_BIN" ]; then
  if [ ! -x /opt/gradle-8.14.6/bin/gradle ]; then
    echo "[env] 安装 Gradle 8.14.6 ..."
    curl -sSL -o /tmp/gradle.zip https://services.gradle.org/distributions/gradle-8.14.6-bin.zip
    unzip -q -o /tmp/gradle.zip -d /opt
  fi
  GRADLE_BIN=/opt/gradle-8.14.6/bin/gradle
fi
run_gradle(){
  "$GRADLE_BIN" assembleRelease --console=plain --no-daemon \
    -Dorg.gradle.jvmargs="-Xmx3000m -XX:MaxMetaspaceSize=512m -XX:ReservedCodeCacheSize=128m -XX:+UseSerialGC" \
    -Pkotlin.compiler.execution.strategy=in-process -Porg.gradle.workers.max=2 \
    > "$BUILD_HOME/build.log" 2>&1
}
if ! run_gradle; then
  if grep -qiE "handshake|Could not resolve|Could not GET|Could not download|timed out|Connection reset|TLS" "$BUILD_HOME/build.log"; then
    echo "[gradle] 网络类失败，重试一次 ..."
    sleep 5
    if ! run_gradle; then
      echo "[gradle] 重试仍失败，停止"
      tail -30 "$BUILD_HOME/build.log"
      exit 1
    fi
  else
    echo "[gradle] 构建失败（疑似源码问题），停止"
    tail -30 "$BUILD_HOME/build.log"
    exit 1
  fi
fi

# ---- 归档 + 记录版本/更新日志 ----
VERSION="$NEW_VERSION"
COMMIT=$(git -C "$REPO" rev-parse --short HEAD)
NAME="folia-${VERSION}-${COMMIT}-release-signed.apk"
SRC="$REPO/android/app/build/outputs/apk/release/app-release.apk"
cp "$SRC" "$BUILD_HOME/$NAME"
cp "$SRC" "$PERSIST/$NAME"
SIZE=$(stat -c %s "$SRC")
SHA=$(sha256sum "$SRC" | awk '{print $1}')
NOTE=$(git -C "$REPO" log -1 --pretty=%s | sed -E 's/^(fix|feat|chore|refactor|perf):[[:space:]]*//')
DATE=$(date +%F)
python3 - "$PERSIST/version.json" "$PERSIST/changelog.json" "$VERSION" "$COMMIT" "$DATE" "$NOTE" "$PERSIST/$NAME" "$SIZE" "$SHA" <<'PY'
import sys,json,os
state,log,ver,commit,date,note,apk,size,sha=sys.argv[1:10]
entry={"version":ver,"commit":commit,"date":date,"note":note}
with open(state,'w',encoding='utf-8') as f:
    json.dump({**entry,"apk":apk,"size_bytes":int(size),"sha256":sha},f,ensure_ascii=False,indent=2)
items=[]
if os.path.exists(log):
    try:
        with open(log,encoding='utf-8') as f: items=json.load(f)
    except Exception: items=[]
if not any(x.get('version')==ver and x.get('commit')==commit for x in items):
    items.insert(0,entry)
with open(log,'w',encoding='utf-8') as f:
    json.dump(items[:50],f,ensure_ascii=False,indent=2)
PY
echo "OK"
echo "VERSION=$VERSION"
echo "COMMIT=$COMMIT"
echo "APK=$PERSIST/$NAME"
echo "SIZE_BYTES=$SIZE"
echo "SIZE_MB=$(python3 -c "print(f'{$SIZE/1048576:.1f}')")"
echo "SHA256=$SHA"
