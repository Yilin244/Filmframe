// One path convention for the browser, CLI and Worker. Preserve original keys on save.
export const normalizeKey=value=>String(value).replace(/\\/g,'/').replace(/\/+/g,'/').replace(/^(?:\.\/|\/)+/,'')
const canonical=value=>normalizeKey(value).replace(/\/$/,'').toLowerCase()
export function mapKey(map,source){
  if(!map?.photos||!source)return
  const root=canonical(map.sourceRoot),file=canonical(source)
  if(root&&!file.startsWith(root+'/'))return
  const rel=root?file.slice(root.length+1):file
  if(!rel||rel.split('/').includes('..'))return
  return Object.keys(map.photos).find(k=>canonical(k)===rel)
}
export function mapEntry(map,source){
  const key=mapKey(map,source)
  return key===undefined?undefined:map.photos[key]
}
