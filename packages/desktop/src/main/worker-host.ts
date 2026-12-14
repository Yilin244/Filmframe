import {Worker} from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import type {Progress,Finished,Contract} from '../shared/types'

type Pending={flag:Int32Array;resolve:(v:any)=>void;reject:(e:Error)=>void;progress?:(p:Progress)=>void;kind:string}
export class WorkerHost{
  private worker?:Worker
  private pending=new Map<string,Pending>()
  constructor(private readonly filename=path.join(__dirname.replace(/app\.asar([\\/])/,'app.asar.unpacked$1'),'render-worker.mjs')){}
  private ensure(){
    if(this.worker)return this.worker
    const worker=this.worker=new Worker(this.filename,{env:{...process.env,...(this.filename.includes('app.asar.unpacked')?{FILMFRAME_FONT_DIR:path.resolve(path.dirname(this.filename),'../assets/fonts')}:{} )}})
    worker.on('message',({id,progress,value,error,cancelled})=>{
      const task=this.pending.get(id)
      if(!task)return
      if(progress){task.progress?.({...progress,batchId:id});return}
      this.pending.delete(id)
      if(cancelled)task.reject(new DOMException('已取消','AbortError'))
      else if(error)task.reject(Error(error))
      else task.resolve(value)
    })
    const stopped=(error:Error)=>{
      if(worker!==this.worker)return
      this.worker=undefined
      for(const job of this.pending.values())job.reject(error)
      this.pending.clear()
    }
    worker.on('error',stopped)
    worker.on('exit',code=>stopped(Error('工作线程退出 '+code)))
    return worker
  }
  run(kind:string,payload?:unknown,progress?:(e:Progress)=>void,id:string=randomUUID()):Promise<any>{
    if(kind==='preview'||kind==='dry'||kind==='palette'){
      for(const [key,task] of this.pending)if(task.kind===kind){
        this.cancel(key)
        this.pending.delete(key)
        task.reject(Error('请求已更新'))
      }
    }
    return new Promise((resolve,reject)=>{
      const worker=this.ensure()
      const flag=new Int32Array(new SharedArrayBuffer(4))
      this.pending.set(id,{resolve,reject,progress,flag,kind})
      try{worker.postMessage({id,type:kind,payload,cancel:flag.buffer})}
      catch(e){this.pending.delete(id);reject(e)}
    })
  }
  cancel(id:string){const task=this.pending.get(id);if(task)Atomics.store(task.flag,0,1)}
  close(){return this.worker?.terminate()}
}
export class Pool{
  interactive=new WorkerHost()
  thumbnails=new WorkerHost()
  private batch?:{id:string;host:WorkerHost;end:Promise<void>}
  start(q:Contract,progress:(p:Progress)=>void,finish:(p:Finished)=>void){
    if(this.busy)throw Error('已有导出任务')
    const id=randomUUID(),host=new WorkerHost()
    const end=host.run('batch',q,progress,id).then(
      result=>finish({...result,batchId:id}),
      error=>finish({batchId:id,cancelled:error.name==='AbortError',error:error.name==='AbortError'?undefined:error.message})
    ).finally(async()=>{this.batch=undefined;await host.close()})
    this.batch={id,host,end}
    return id
  }
  cancel(id:string){if(this.batch?.id===id)this.batch.host.cancel(id)}
  private matte?:Promise<unknown>
  get busy(){return !!this.batch||!!this.matte}
  async exportMatte(q:import('../shared/types').MatteInput):Promise<import('../shared/types').MatteResult>{
    if(this.busy)throw Error('已有导出任务')
    const host=new WorkerHost()
    const run=host.run('matte',q).finally(async()=>{await host.close();this.matte=undefined})
    this.matte=run
    return run
  }
  async close(){
    if(this.matte)await this.matte.catch(()=>{})
    if(this.batch){this.cancel(this.batch.id);await this.batch.end}
    await Promise.all([this.interactive.close(),this.thumbnails.close()])
  }
}
