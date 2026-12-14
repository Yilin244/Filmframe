import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {execute,hashFile} from '../src/planner.mjs'
import {artLayout} from '../src/art.mjs'
import {cli} from '../../cli/src/cli.mjs'
const digest=b=>createHash('sha256').update(b).digest('hex')
const rgb=(f,r)=>sharp(f).extract({left:r.x,top:r.y,width:r.width,height:r.height}).removeAlpha().raw().toBuffer()
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'))
async function sample(t,scene='',extra={},dims=[1600,1200],base='#99A5B4'){
 const dir=await fs.mkdtemp(path.join(import.meta.dirname,'study-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
 const [w,h]=dims,f=path.join(dir,'scene.png'),editorialMap=path.join(dir,'map.json')
 const svg=(body,W=w,H=h)=>Buffer.from('<svg width="'+W+'" height="'+H+'" xmlns="http://www.w3.org/2000/svg">'+body+'</svg>')
 await sharp(svg('<rect width="100%" height="100%" fill="'+base+'"/>'+scene)).png().toFile(f)
 await sharp(svg('<path fill="#558daa" d="M0 600L900 20L2100 600Z"/>',2100,620)).png().toFile(path.join(dir,'ink.png'))
 const entry={abstract:{image:'ink.png',sourceSha256:await hashFile(f),title:'Earlier'},...extra}
 const save=()=>fs.writeFile(editorialMap,JSON.stringify({schemaVersion:'1.0',photos:{'scene.png':entry}}))
 await save()
 const plan={output:path.join(dir,'out'),options:{profile:'art',theme:'chalk',style:'minimal',showMeta:'false',editorialMap},jobs:[{id:'probe',sources:[f]}]}
 const render=async opt=>(await json((await execute(plan,opt)).manifest)).items[0]
 const dry=async opt=>(await execute(plan,opt,true)).jobs[0]
 const oil=async opt=>{const {outputs:{art:a}}=await render(opt);return {a,raw:await rgb(a.path,a.art.painting),w:a.art.painting.width,h:a.art.painting.height}}
 return {dir,render,dry,oil,plan,entry,save,f}
}
test('单源题名、独立题注、空题与旧映射',async t=>{
 const {render,dry,entry,save}=await sample(t,'',{workTitle:'冬日 River'})
 assert.equal((await dry()).art.title,'冬日 River')
 const row=await render({caption:'冬日 River',showMeta:'true'})
 assert.equal(row.outputs.art.art.title,'冬日 River')
 assert.equal(row.outputs.master.editorial.items[1].text,'冬日 RIVER')
 assert.equal(row.outputs.master.labels.length,0)
 assert.match((await render({showMeta:'true',caption:'西岸'})).outputs.master.labels.join(''),/西岸/)
 assert.equal((await dry({workTitle:'新题'})).editorial.master.items[1].text,'新题')
 entry.workTitle='';await save()
 assert.equal((await dry()).editorial.master.items.length,1)
 assert.equal((await dry({caption:'题注'})).art.title,'')
 delete entry.workTitle;await save()
 assert.equal((await dry({caption:'原题'})).art.title,'原题')
 assert.equal((await dry()).editorial.master.items[1].text,'EARLIER')
})
test('无效题名和没有原片绑定的区域提示在预检拒绝',async t=>{
 const {dry,entry,save}=await sample(t,'',{workTitle:45})
 await assert.rejects(dry(),/workTitle/)
 entry.workTitle='Roof';entry.accent=[.1,.9];delete entry.abstract.sourceSha256;await save()
 await assert.rejects(dry(),/accent/)
 entry.guide=[{box:[0,0,1,2],kind:'water'}];delete entry.accent;await save()
 await assert.rejects(dry(),/guide/)
})
test('横图视频独立占高、长题不断字、16:9 母版不变',async t=>{
 const title='Across the Wide and Winding River Below the Blue Mountains '.repeat(2).trim()
 const {dry}=await sample(t,'',{workTitle:title})
 const d=await dry({profile:'both',masterCanvas:'16:9'})
 assert.equal(d.video.rects[0].height,2391)
 const q=d.editorial.video
 assert.equal(q.items[1].text,title.toUpperCase())
 assert.ok(q.warnings.some(e=>e.code==='title-fit'))
 assert.ok(Math.abs(d.master.rects[0].height/d.master.height-.678)<.002)
})
test('竖幅与横向自适应画布的实际基线和墨迹',async t=>{
 for(const dims of [[900,1200],[2100,900]]){
 const {render}=await sample(t,'',{workTitle:'A Very Long Name of Light'},dims)
 const q=(await render({profile:'video'})).outputs.video
 const [a,b]=q.editorial.items,p=q.photoRects[0]
 assert.ok(a.rect.y>p.y+p.height+42)
 const data=await rgb(q.path,b.rect),ink=[]
 for(let i=0;i<data.length;i+=3)if(data[i+1]<187)ink.push(Math.floor(i/3/b.rect.width))
 const h=ink.at(-1)-ink[0]+1
 const screen=h*Math.min(1080/q.height,1920/q.width)
 assert.ok(screen>=18&&screen<=22,'1080p ink '+screen)
 assert.ok(q.height-b.rect.y-ink.at(-1)>q.height*.035)
 assert.ok(b.baseline>0)
 }
})
test('小面积色群靠近长幅边缘，无提示且孤点不参与',async t=>{
 const {render}=await sample(t,'<path d="M30 340h37v18H30Z" fill="#d9690c"/><rect x="400" y="302" width="1" height="1" fill="red"/>',{},[1800,800])
 const p=(await render()).outputs.art.art.palette
 assert.deepEqual(p.map(a=>a.role),['shadow','mid','light','accent'])
 assert.ok(parseInt(p[3].hex.slice(1,3),16)>185&&p[3].uv[0]<.05)
 assert.ok(Math.abs(p.reduce((n,c)=>n+c.share,0)-1)<.0003)
})
test('低饱和保留真实色相和明度，无虚构彩度',async t=>{
 const {render}=await sample(t,'<path d="M0 200h1600v200H0Z" fill="#333536"/><path d="M0 500h1600v250H0Z" fill="#838282"/><path d="M0 800h1600v200H0Z" fill="#cecdcc"/>',{},undefined,'#eaebec')
 const p=(await render()).outputs.art.art.palette
 assert.equal(new Set(p.map(c=>c.name)).size,4)
 assert.equal(p[3].role,'accent')
 for(const c of p){const vals=[...Buffer.from(c.hex.slice(1),'hex')];assert.ok(Math.max(...vals)-Math.min(...vals)<8)}
})
test('下伸字、双行、长跋、中英文、留空日期和恢复旧色注',async t=>{
 const {render,dir,f}=await sample(t)
 for(const title of ['The Ridge That Parts the Light','g j p q y in the Valley','山下白屋']){
 const notes='Bright water follows the old path through the shadows of the tall trees.'
 const a=(await render({workTitle:title,artNotes:notes,artDate:''})).outputs.art.art
 assert.equal(a.title,title)
 assert.equal(a.date,'')
 const rows=a.typesetting.lines
 assert.equal(rows.filter(i=>i.kind==='note').map(i=>i.text).join(' '),notes)
 if(title.startsWith('The Ridge'))assert.equal(rows.filter(i=>i.kind==='title').length,2)
 for(let i=1;i<rows.length;i++)assert.ok(rows[i].top-rows[i-1].bottom>=.19*rows[i-1].size)
 }
 const res=await cli(['render',f,'--profile','art','--art-color-labels','-o',path.join(dir,'labels')])
 assert.equal((await json(res.manifest)).items[0].outputs.art.art.typesetting.labels,true)
})
test('大面有底色，同景冷绘可复现，不同场景收笔有别',async t=>{
 const a=await sample(t),b=await sample(t,'<path d="M170 0L1100 0L760 440Z" fill="#d9ae64"/>')
 const first=await a.oil(),again=await a.oil({force:true}),second=await b.oil()
 assert.equal(digest(first.raw),digest(again.raw))
 const {w,h,raw}=first
 let count=0,holes=0,soft=0
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=(y*w+x)*3,white=raw[i]>225
 if(x<w*.2&&raw[i]>178&&raw[i]<215)soft++
 if(y>.85*h&&white!==(second.raw[i]>225))count++
 if(x>.25*w&&x<.75*w&&y>.25*h&&y<.75*h&&white)holes++
 }
 assert.ok(count>w*h*.002,'不同画下沿轮廓差异 '+count)
 assert.ok(holes<w*h*.001)
 assert.ok(soft>w*h*.004,'边缘半干色过渡 '+soft)
})
const shape=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>'
test('暗地斜线连续、两边不串色',async t=>{
 const {oil}=await sample(t,shape('M240 1000L1360 430L1360 444L240 1022Z','#109ab9'),{},undefined,'#333237')
 const {raw,w,h}=await oil()
 let yes=0,leak=0
 for(let x=0;x<100;x++){
 const u=.19+.006*x,y=(1011-(u*1600-240)*574/1120)/1200
 const cyan=dy=>{const i=(Math.round(y*h+dy)*w+Math.round(u*w))*3;return raw[i+2]-raw[i]>65}
 if([-1,0,1].some(cyan))yes++
 if(cyan(16)||cyan(-16))leak++
 }
 assert.ok(yes>=85&&leak<=4,JSON.stringify({yes,leak}))
})
test('深檐、白顶、檐下亮隙与立柱各自保留',async t=>{
 const {oil}=await sample(t,shape('M430 680L720 500L1170 600V660Z','#fffbed')+shape('M430 680L1170 660V687L430 712Z M600 690h22v170h-22ZM960 680h24v180h-24Z','#282321'))
 const {raw,w,h}=await oil()
 const at=(x,y)=>raw[(Math.round(y*h/1200)*w+Math.round(x*w/1600))*3]
 assert.ok(at(790,605)>205&&at(790,680)<90&&at(790,765)>104&&at(610,763)<90&&at(972,780)<90)
})
test('分汊两臂与中间草洲',async t=>{
 const {oil}=await sample(t,shape('M780 200H815L815 535L1290 880L1260 914L798 576L324 915L300 886L780 535Z','#396991'),{},undefined,'#b57537')
 const {raw,w,h}=await oil()
 for(const [x,y] of [[535,739],[800,431],[1070,754],[802,550],[800,800]]){
 const i=(Math.round(y*h/1200)*w+Math.round(x*w/1600))*3
 assert.ok((raw[i+2]-raw[i])*(y===800?-1:1)>30,[x,y,...raw.subarray(i,i+3)].join('/'))
 }
})
test('三道片边与夹层文字只留在原片',async t=>{
 const {render}=await sample(t,shape('M65 15h1470v36H65ZM70 93h1460v40H70Z','#ebc179')+shape('M108 155h1384v910H108Z','#85A096'),{},undefined,'#090808')
 const a=(await render()).outputs.art
 assert.ok(Math.abs(a.art.subject.top-155)<=5)
 assert.deepEqual([a.photoRects[0].width,a.photoRects[0].height],[1600,1200])
})
test('JPEG 极限几何、实出旋正与 --no-preserve-icc',async t=>{
 const l=artLayout({width:61500,height:43000},{})
 assert.equal(Math.max(l.width,l.height),65500);assert.ok(l.warnings.length)
 const {dir,f}=await sample(t)
 const p=path.join(dir,'wide.jpg')
 await sharp(f).withMetadata({orientation:6}).withIccProfile('p3').jpeg().toFile(p)
 const res=await cli(['render',p,'--profile','art','--no-preserve-icc','-o',path.join(dir,'sRGB')])
 for(const o of Object.values((await json(res.manifest)).items[0].outputs)){
 const m=await sharp(o.path).metadata()
 assert.equal(m.orientation,1);assert.deepEqual([o.photoRects[0].width,o.photoRects[0].height],[1200,1600])
 assert.ok(m.icc&&!m.icc.equals((await sharp(p).metadata()).icc))
 }
})
