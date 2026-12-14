#!/usr/bin/env node
import {cli} from '../src/cli.mjs'
try{
  const result=await cli(process.argv.slice(2))
  console.log(typeof result==='string'&&!process.argv.includes('--json')?result:JSON.stringify(result,null,2))
}catch(e){
  if(process.argv.includes('--json'))console.log(JSON.stringify({error:e.message}))
  else console.error(e.message)
  process.exitCode=1
}
