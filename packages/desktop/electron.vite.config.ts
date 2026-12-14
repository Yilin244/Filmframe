import {defineConfig,externalizeDepsPlugin} from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import {copyFileSync,cpSync} from 'node:fs'
export default defineConfig({
  main:{plugins:[externalizeDepsPlugin(),{name:'worker-entry',writeBundle(){copyFileSync('src/main/render-worker.mjs','out/main/render-worker.mjs')
    cpSync('../../assets/fonts','out/assets/fonts',{recursive:true})}}]},
  preload:{plugins:[externalizeDepsPlugin()]},
  renderer:{
    plugins:[react(),tailwind()],
    resolve:{dedupe:['react','react-dom']},
    optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','lucide-react','zustand']},
    server:{host:'127.0.0.1',hmr:false}
  }
})
