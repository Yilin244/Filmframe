import path from 'node:path'
import fs from 'node:fs/promises'
import {existsSync} from 'node:fs'
import sharp from 'sharp'
const system=path.join(process.env.WINDIR||'.','Web/Wallpaper/ThemeC')
const folder=path.resolve(import.meta.dirname,'../../../tmp/fixtures')
const file=n=>'img'+n+'.jpg'
const input=n=>path.join(system,file(n))
export const scenery=n=>existsSync(input(n))?input(n):path.join(folder,file(n))
// Clean CI machines may not have the Windows wallpaper pack. Never copy it into Git.
for(const n of [28,29,30,31]){
  if(existsSync(input(n)))continue
  await fs.mkdir(folder,{recursive:true})
  const w=2400,h=1600,pixels=Buffer.alloc(w*h*3)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*3,fx=x/w,fy=y/h
    const d=Math.sin(17*fx+n)*.13+Math.sin(53*fx)*.025
    const light=fy<.45+d?1-fy*.3:fy<.7+d?.63+fx*.15:.32+fy*.34
    const t=light*(.9+.06*Math.sin(x*.021+y*.033)+.025*Math.cos(y*.089))
    pixels[i]=Math.round((90+100*fx)*t)
    pixels[i+1]=Math.round((148+52*fy)*t)
    pixels[i+2]=Math.round((239-140*fy)*t)
  }
  await sharp(pixels,{raw:{width:w,height:h,channels:3}}).jpeg({quality:94}).toFile(scenery(n))
}
