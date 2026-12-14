import sharp from 'sharp'
export function filmStock(path, override){
  const value=override||path
  const m=/(ektar|portra)[ _-]*(100|160|400|800)/i.exec(value)
  return m?'KODAK '+m[1].toUpperCase()+' '+m[2]:override||''
}
export async function hasBorder(file){
  const {data,info:{width:w,height:h}}=await sharp(file,{limitInputPixels:false}).rotate().resize(320,320,{fit:'inside'}).greyscale().raw().toBuffer({resolveWithObject:true})
  const bx=Math.max(1,Math.round(w*.025)),by=Math.max(1,Math.round(h*.025)),sides=[[],[],[],[]]
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const v=data[y*w+x]
    if(x<bx)sides[0].push(v)
    if(x>=w-bx)sides[1].push(v)
    if(y<by)sides[2].push(v)
    if(y>=h-by)sides[3].push(v)
  }
  return sides.every(side=>side.sort((a,b)=>a-b)[Math.floor(side.length/2)]<28)
}
