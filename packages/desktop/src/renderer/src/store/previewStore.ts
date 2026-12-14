import {create} from 'zustand'
import type {Geometry,Preview,Profile,Subject,Swatch} from '../../../shared/types'
export type InspectorTab='mount'|'oil'|'abstract'|'delivery'|'advanced'
interface State{
  activeProfile:Profile;inspectorTab:InspectorTab;scopeGlobal:boolean;letterbox:boolean;viewMode:'preview'|'annotate';showGuides:boolean;zoom:number;spreadStep:number;loading:boolean
  requestId:number;previewUrl?:string;previewMeta?:Preview;dryRunData?:Geometry;subjectInfo?:Subject;livePalette?:Swatch[];error?:string
}
export const usePreviewStore=create<State>(()=>({activeProfile:'master',inspectorTab:'mount',scopeGlobal:false,letterbox:false,viewMode:'preview',showGuides:false,zoom:0,spreadStep:1,loading:false,requestId:0}))
export const preview=usePreviewStore.setState
export const setInspectorTab=(inspectorTab:InspectorTab)=>preview({inspectorTab})
