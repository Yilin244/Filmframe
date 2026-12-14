export type Profile='master'|'video'|'art'|'abstract'
export type DeliverProfile='master'|'video'|'art'|'abstract'
export type Point=[number,number]
export type Guide={kind:'focus'|'water'|'sky'|'snow'|'trees',box:[number,number,number,number]}
export interface Rect{x:number;y:number;width:number;height:number}
export interface Crop{left:number;top:number;width:number;height:number}
export interface Subject{width:number;height:number;subject:Crop|null;normalized:Crop}
export interface Swatch{hex:string;role:string;name:string;share:number;method:string;region?:Crop}
export interface Options{
  [key:string]:unknown
  fontDir?:string;logo?:string;logoDir?:string;artDate?:string;artNotes?:string;caption?:string;editorialGear?:boolean
  chapterGroups?:string[];tagRules?:TagRule[];selectedGallery?:boolean;wideAlsoLetterbox?:boolean;tallAlsoLetterbox?:boolean
  rawBorder?:boolean;transparentOuter?:boolean;withExif?:boolean;showMeta?:string
  profile?:Profile|'both';deliverProfiles?:DeliverProfile[];preset?:string;theme?:string;style?:string;bg?:string;workTitle?:string
  artAccent?:Point;artGuide?:Guide[];progressive?:boolean;editorialMap?:string
  frameNumbers?:string[];frameNo?:string;frameStart?:number;tag?:string;resolvedTag?:string
  artStyle?:number;artExtend?:number;artPaper?:string;artDecor?:string;artBrushScale?:number;artAbstraction?:number;artImpasto?:number;artChroma?:number
  abstractStyle?:string;abstractLayout?:string;abstractDensity?:number;abstractFidelity?:number;abstractPalette?:string;abstractPaper?:string;abstractShowPalette?:boolean
}
export interface Job extends Options{id:string;sources:string[];members?:Job[]}
export interface Plan{schemaVersion?:string;output:string;options:Options;jobs:Job[];overlays?:boolean}
export type GearKind='camera'|'filmStock'
export type GearAsset={image:string;label?:string;models?:string[];stocks?:string[]}
export type GearChange={op:'add';id:string;asset:GearAsset}|{op:'remove';id:string}|{op:'assign';kind:GearKind;id?:string|null}
export type GearHit={id:string|null;label?:string;source:string;matchedOn?:string;reason?:string;evidence?:string}
export interface Entry{gear?:Partial<Record<GearKind,string|null>>;abstract?:{image?:string;sourceSha256?:string};sourceSha256?:string;guide?:Guide[];accent?:Point;workTitle?:string}
export interface Editorial{schemaVersion:string;sourceRoot:string;photos?:Record<string,Entry>;gearAssets?:Record<string,GearAsset>}
export interface MatteInput{ratio:string;sizes:string;output:string}
export interface MatteResult{manifest:string;preview:string;outputs:{path:string;width:number;height:number;windowHeight:number}[]}
export type TagRule={contains:string;label:string}
export interface Chapter{chapterGroups:string[];tagRules:TagRule[];selectedGallery:boolean}
export type Decoration={kind:string;rect:Rect;alphaBounds?:Rect;scale?:{x:number;y:number};imageIndex:number;text?:string}
export interface Photo{path:string;name:string;thumb:string;original:string;width:number;height:number;film:boolean;rawBorder:boolean;aspectClass:string;recommendedPreset:string;exif:Record<string,string|number>;subjectInfo:Subject}
export interface ImportResult{photos:Photo[];warnings:string[];output:string}
export interface Capabilities{version:string;art:string;abstract:string;editorial:string;fonts:Record<string,string>;schema:{choices:Record<string,string[]>;defaults:Options;formats:string[];guideKinds:Guide['kind'][];ranges?:Record<string,[number,number]>};native:{sharp:string;canvas:number};thread:number}
export interface Contract{plan:Plan;editorialMap?:Editorial;planDir?:string}
export interface Proof extends Contract{letterbox?:boolean;job:Job;profile:Profile;requestId:number;frameStep?:number;maxEdge?:number}
export interface Geometry{width:number;height:number;photoRects:Rect[];cardRect?:Rect;art?:{painting:Rect;text:Rect;paper?:string;decor?:string;palette?:Swatch[];guide?:Guide[];accent?:Point;style?:number;extend?:number;recipe?:Record<string,unknown>;extensions?:Array<{kind:string;side:string;reachPx:number;originUv:[number,number]}>};abstract?:{artworkRect:Rect;textRect:Rect;source:'generated'|'external';style:string;layout:string;density:number;fidelity?:number;paletteMode?:string;paper?:string;showPalette?:boolean;palette?:Swatch[];seed?:number;title?:string;assetPath?:string;alphaBounds?:Rect};editorial?:{items?:Decoration[];warnings?:{code:string;reason:string;requested?:Rect}[];skipped?:{reason:string}[];reasons?:string[]};gear?:Record<GearKind,GearHit>[];fontSources?:Record<string,string>;warnings:string[]}
export interface Preview extends Geometry{url:string;requestId:number;elapsedMs:number;sequenceFrames:number[]}
export interface Asset{width:number;height:number;sha256:string;alphaBounds:Rect;hasAlpha:boolean;warnings:string[];editorialMap?:Editorial}
export interface Progress{batchId:string;phase:string;completed:number;total:number;cacheHits:number;elapsedMs:number;currentFile?:string;currentJobId?:string;warnings:string[]}
export interface Finished{batchId:string;cancelled?:boolean;error?:string;output?:string;rendered?:number;cacheHits?:number;manifest?:string;preview?:string;items?:number}
export type Kind='plan'|'map'|'manifest'
export interface Documents{plan?:Plan;editorialMap?:Editorial;planFilePath?:string;mapFilePath?:string;manifest?:{items:Array<{id:string;outputs:Record<string,{path:string;sequenceFrames:string[]}>}>}}
export interface Bridge{
  getCapabilities():Promise<Capabilities>
  setCloseGuard(value:boolean):Promise<void>
  confirmReset():Promise<boolean>
  pickGearImage():Promise<string|undefined>
  pickLogoDir():Promise<string|undefined>
  pickLogoFile():Promise<string|undefined>
  pickFontDir():Promise<string|undefined>
  inspectGearAsset(file:string):Promise<Asset>
  editGear(map:Editorial|undefined,source:string,change:GearChange):Promise<Editorial>
  importChapter(dir:string,options:Options):Promise<Plan>
  exportMatte(params:MatteInput):Promise<MatteResult>
  pickFiles():Promise<string[]>;pickDirectory(output?:boolean):Promise<string|undefined>
  pickPlanFile():Promise<string|undefined>;savePlanFile():Promise<string|undefined>
  pickEditorialMap():Promise<string|undefined>;saveEditorialMap():Promise<string|undefined>
  pickAbstractImage():Promise<string|undefined>;drop(files:File[],abstract?:boolean):Promise<string[]>
  importPaths(paths:string[]):Promise<ImportResult>
  readJson(file:string,kind:Kind):Promise<Documents>
  writeJson(file:string,kind:'plan'|'map',data:Plan|Editorial,map?:Editorial):Promise<string>
  openPath(file:string):Promise<void>
  detectSubject(file:string):Promise<Subject>
  samplePalette(file:string,rect:Crop|null,hint?:Point):Promise<Swatch[]>
  inspectAbstract(file:string|null,source?:string,map?:Editorial):Promise<Asset>
  dryRun(q:Proof):Promise<Geometry>;renderPreview(q:Proof):Promise<Preview>
  startBatch(q:Contract):Promise<string>;cancelBatch(id:string):Promise<void>
  onProgress(fn:(e:Progress)=>void):()=>void;onFinished(fn:(e:Finished)=>void):()=>void
}
declare global{interface Window{filmframe:Bridge}}
