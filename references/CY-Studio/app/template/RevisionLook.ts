export const palettes = {
  cream:{bg:'#f5efe2',card:'#fffaf0',ink:'#342923',accent:'#874730',muted:'#655444',line:'#d4bfa5'},
  white:{bg:'#f0f3f5',card:'#ffffff',ink:'#202930',accent:'#305f78',muted:'#52626a',line:'#c4d0d7'},
  dark:{bg:'#202629',card:'#30383b',ink:'#faf2e5',accent:'#ffc982',muted:'#d5ccc0',line:'#737774'},
};

export type Replacement = {from:number; to:number; offset:number; file:string; kind:'image'|'video'; name:string};

export type EditColors = Pick<typeof palettes.cream,'bg'|'card'|'ink'|'accent'|'line'>;

export type RevisionLook = {
  header?: string;
  palette?: keyof typeof palettes;
  captions?: 'larger' | 'smaller';
  motion?: Record<string, number>;
  replacements?: Replacement[];
  illustrations?: Record<string, Replacement>;
  hiddenIllustrations?: string[];
  effectColors?: EditColors;
};

export const palette = (look?: RevisionLook) => look?.palette ? palettes[look.palette] : undefined;
export const captionSize = (look?: RevisionLook) => look?.captions === 'larger' ? 1.15 : look?.captions === 'smaller' ? .88 : 1;
export const motionScale = (look: RevisionLook | undefined, index: number) => look?.motion?.[String(index)] ?? look?.motion?.all ?? 1;
