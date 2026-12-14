import {app,BrowserWindow,protocol,Menu,session,dialog} from 'electron'
import path from 'node:path'
import {Pool} from './worker-host'
import {Media} from './media-protocol'
import {registerIPC} from './ipc'
protocol.registerSchemesAsPrivileged([{scheme:'filmframe-media',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
import {zh} from '../renderer/src/i18n/zh-CN'
const pool=new Pool()
let main:BrowserWindow|undefined
let shuttingDown=false
app.whenReady().then(async()=>{
  const media=new Media(app.getPath('temp'),pool)
  await media.init()
  Menu.setApplicationMenu(null)
  const win=new BrowserWindow({title:'FilmFrame Studio',backgroundColor:'#090B0E',width:1440,height:900,minWidth:1280,minHeight:800,
    webPreferences:{preload:path.join(__dirname,'../preload/index.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}})
  if(!app.isPackaged)win.webContents.on('console-message',e=>{if(e.level==='error')console.error('DEV_CONSOLE_ERROR',e.message)})
  main=win
  let dirty=false
  const confirmDiscard=(message:string)=>dialog.showMessageBoxSync(win,{
    type:'warning',buttons:[zh.cancel,zh.discardConfirm],defaultId:0,cancelId:0,message,noLink:true
  })===1
  registerIPC(win,pool,media,value=>{dirty=value},()=>confirmDiscard(zh.resetConfirm))
  win.on('close',event=>{
    if((dirty||pool.busy)&&!confirmDiscard(zh.discard))event.preventDefault()
  })
  win.on('closed',()=>{main=undefined})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  session.defaultSession.setPermissionRequestHandler((_wc,_p,cb)=>cb(false))
  const url=process.env.ELECTRON_RENDERER_URL
  if(!app.isPackaged&&url&&['localhost','127.0.0.1'].includes(new URL(url).hostname))await win.loadURL(url)
  else await win.loadFile(path.join(__dirname,'../renderer/index.html'))
}).catch(e=>{console.error(e);app.exit(1)})
app.on('window-all-closed',()=>app.quit())
app.on('before-quit',event=>{
  if(shuttingDown)return
  event.preventDefault()
  if(main&&!main.isDestroyed()){main.close();return}
  shuttingDown=true
  pool.close().finally(()=>app.quit())
})
