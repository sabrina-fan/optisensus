import React from 'react';
import * as R from 'cy-real-remotion';
import {CYContext} from 'cy-editor-runtime';
export * from 'cy-real-remotion';
export let CYRoot:any;
// Only the auto book composition can replace its single mastered track.
const BookMix=React.createContext<string|null>(null);
export const Audio=React.forwardRef<any,any>((props,ref)=>{
  const mix=React.useContext(BookMix);
  return <R.Audio {...props} src={mix || props.src} ref={ref}/>;
});
export const Composition=(props:any)=>{
  const component=React.useMemo(()=>{const Original=props.component;return (p:any)=><CYContext.Provider value={p.__cyEdits||[]}><BookMix.Provider value={props.id==='BookAuto' ? p.__cySoundUrl || null : null}><Original {...p}/></BookMix.Provider></CYContext.Provider>;},[props.component,props.id]);
  return <R.Composition {...props} component={component}/>;
};
export const registerRoot=(root:any)=>{CYRoot=root;if(!CY_PREVIEW)R.registerRoot(root);};
