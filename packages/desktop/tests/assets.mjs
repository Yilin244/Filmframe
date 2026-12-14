import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
// Original, non-branded transparent fixtures. All photographs remain on the test machine.
export async function makeAssets(root){
  const logos=path.join(root,'标记 # [01]'),fonts=path.join(root,'字库 # [01]')
  for(const d of [logos,fonts])await fs.mkdir(d,{recursive:true})
  await fs.copyFile(new URL('../../../assets/fonts/SourceCodePro-Regular.ttf',import.meta.url),path.join(fonts,'Inter-Regular.ttf'))
  const make=async(name,w,h,markup)=>{
    const file=path.join(root,name+'.png')
    await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">'+markup+'</svg>')).png().toFile(file)
    return file
  }
  const ink=await make('湖畔 # [01]',1640,520,`
    <defs><linearGradient id="snow" x2=".4" y2="1"><stop stop-color="#b5cdd5"/><stop offset="1" stop-color="#dee3e3"/></linearGradient>
    <linearGradient id="lake"><stop stop-color="#6494a0"/><stop offset=".64" stop-color="#1d606b"/><stop offset="1" stop-color="#4b8d90"/></linearGradient></defs>
    <circle cx="921" cy="142" r="94" fill="#e0b57e"/>
    <path fill="url(#snow)" d="M45 269L280 166L445 58L621 183L715 147L963 235L1160 158L1538 261Z"/>
    <path fill="#809faa" d="M34 266L243 194L445 58L368 167L411 165L322 236L570 184L700 239Z"/>
    <path fill="#365a61" d="M57 265L224 224L392 245L485 212L623 238L755 253L1103 238L1369 186L1584 257Z"/>
    <path fill="url(#lake)" d="M36 279L1583 272L1169 330L696 363L531 424L724 451L339 402L525 341L1081 301L164 309Z"/>
    <path fill="#c09a60" d="M1602 280L1316 299L1111 348L1382 351L943 412L753 463L917 401L1187 348L1026 338Z"/>
    <path fill="#aec2c4" d="M209 329L469 318L312 344L429 381Z"/>`)
  const camera=await make('机身 # [01]',500,420,`
    <g stroke="#253137" stroke-width="8" stroke-linejoin="round">
    <path d="M23 107H174L195 53H305L327 107H477V358H23Z" fill="#adb3b5"/>
    <rect x="24" y="151" width="452" height="180" fill="#394448"/>
    <rect x="47" y="79" width="83" height="27" rx="5" fill="#3c4446"/>
    <rect x="376" y="75" width="62" height="31" rx="6" fill="#737b7d"/>
    <rect x="208" y="73" width="82" height="27" rx="4" fill="#232d33"/>
    <circle cx="249" cy="231" r="129" fill="#959fa1"/>
    <circle cx="249" cy="231" r="119" fill="#222729"/>
    <circle cx="249" cy="231" r="96" fill="#536268"/>
    <circle cx="249" cy="231" r="76" fill="#192c37"/>
    <circle cx="249" cy="231" r="52" fill="#294857"/>
    <circle cx="249" cy="231" r="31" fill="#11242b"/></g>
    <circle cx="218" cy="191" r="17" fill="#8ab7b7"/><circle cx="402" cy="190" r="10" fill="#d8946a"/>`)
  const stock=await make('卷材',260,400,'<rect x="50" y="24" width="160" height="345" rx="20" fill="#162e39"/><rect x="50" y="82" width="160" height="210" fill="#d6b06d"/>')
  const logo=await make(path.join(path.basename(logos),'Test'),400,130,'<path d="M15 115L87 15L157 115L203 42L277 115L320 20L386 115Z" fill="#29364a"/>')
  return {ink,camera,stock,logo,logos,fonts}
}
