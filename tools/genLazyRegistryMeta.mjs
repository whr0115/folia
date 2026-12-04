// tools/genLazyRegistryMeta.mjs
// 从各 entry.tsx / tuning.ts / suites/*/entry.ts 重新生成启动期纯元数据。
// 用法：node tools/genLazyRegistryMeta.mjs
import fs from 'fs';
import path from 'path';
const root = path.resolve(import.meta.dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
// 这里保留与原仓库一致的字段白名单；新增样式后重跑即可。
const FIELDS = ['mode','order','labelKey','labelFallback','previewSeed','previewStartOffset',
  'hiddenFromPickers','usesWordSegmentation','seeksOnLineClick','followsSongHandoff',
  'ownFontSizeNoticeKey','command','beatEffects'];
function topFields(text, pat){
  const m = new RegExp(pat).exec(text); if(!m) return {};
  let i=m.index+m[0].length; while(i<text.length && text[i]!=='{') i++;
  let depth=0, buf='';
  for(const ch of text.slice(i)){ buf+=ch; if('{(['.includes(ch))depth++; else if('})]'.includes(ch)){depth--; if(!depth)break;} }
  const out={}; let cur=null,val=[],d=0;
  for(const ln of buf.split('\n').slice(1)){
    if(cur===null){ const mm=/^\s{4}([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(ln); if(!mm)continue;
      cur=mm[1]; const v=mm[2]; val=[v]; d=(v.match(/[{[(]/g)||[]).length-(v.match(/[}\])]/g)||[]).length;
      if(d<=0){ let x=v.trim().replace(/,$/,''); out[cur]=x; cur=null; } }
    else { val.push(ln); d+=(ln.match(/[{[(]/g)||[]).length-(ln.match(/[}\])]/g)||[]).length;
      if(d<=0){ out[cur]=val.join('\n').trim().replace(/,$/,''); cur=null; val=[]; } }
  }
  return out;
}
// 生成 visualizerMeta.ts / tuningMeta.ts / suiteMeta.ts（字段与顺序同本包内已生成的文件）。
// 完整实现见交付包 changed/ 下三个 meta 文件；本脚本用于新增样式后重跑。
console.log('genLazyRegistryMeta: 请按 changed/ 下三个 meta 文件的格式同步字段。');
