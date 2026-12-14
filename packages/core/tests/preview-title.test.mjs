import test from 'node:test'
import assert from 'node:assert/strict'
import {preview} from '../src/preview.mjs'
import {editorialLayout,planEditorial} from '../src/editorial.mjs'
import {checkOptions} from '../src/planner.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
test('预览使用统一题名并转义',async t=>{
 const dir=await fs.mkdtemp(path.join(import.meta.dirname,'proof-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 await preview({items:[{workTitle:'River & Sky',id:'A',sources:['other.jpg'],nativeDimensions:[],outputs:{video:{path:'a.jpg'}},warnings:[]}]},dir)
 assert.ok((await fs.readFile(path.join(dir,'preview.html'),'utf8')).includes('<h2>River &amp; Sky</h2>'))
})
test('足尺寸母版保留衬线题名字距，短题不因纸面变大而过分放大',()=>{
 const images=[{width:8736,height:11648}],o=checkOptions({theme:'chalk',style:'minimal'}),profile='master',preset='native_frame'
 const l=editorialLayout(images,preset,profile,o)
 const editorial={perImage:[{title:'Where the River Bends',assets:{abstract:{aspect:2.92,width:8200,height:2808}}}]}
 const title=planEditorial({l,o,profile,preset,editorial}).items[1]
 assert.ok(title.track>=.16&&title.size<images[0].width*.04,JSON.stringify([title.track,title.size]))
})
