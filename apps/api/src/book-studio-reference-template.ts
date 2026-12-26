// 由受控渲染器逐帧设置进度。模型仅能选择预定义运动，不能提供 CSS 或脚本。
export function referenceStyles(variant: 0 | 1 | 2 | undefined): string {
  if (variant === undefined) return ''
  const variants = [
    '',
    '.card{text-align:center;transform:translateY(125px) scale(.9)} #scene-tokens{justify-content:center}',
    '.card{transform:translate(15px,135px) scale(.87)} #scene-title{border-left:9px solid currentColor;padding-left:30px}',
  ]
  return `
 ${variants[variant]}
 #book-root{--enter:clamp(0,calc(1 - var(--progress)*4),1)}
 #scene-tokens{padding:40px 0;gap:32px}
 .token{font-size:42px;padding:24px;overflow-wrap:anywhere}
 [data-motion="type-reveal"] #scene-title{clip-path:inset(0 calc(var(--enter)*100%) 0 0)}
 [data-motion="page-turn"] #scene-body{transform-origin:left;transform:perspective(1000px) rotateY(calc(var(--enter)*-85deg))}
 [data-motion="mask-uncover"] #scene-body{clip-path:circle(calc((1 - var(--enter))*100%))}
 [data-motion="page-focus"] #scene-body{transform:scale(calc(.92 + var(--progress)*.1))}
 [data-motion="keyword-stack"] #scene-tokens,[data-motion="step-route"] #scene-tokens{flex-direction:column}
 [data-motion="step-route"] .token{border-left:10px solid currentColor;translate:calc(var(--enter)*70px) 0}
 [data-motion="keyword-stack"] .token{translate:0 calc(var(--enter)*100px)}
 [data-motion="keyword-stack"] .token:nth-child(even){margin-left:60px}
 [data-motion="branch-map"] .token{border-radius:48px;scale:calc(1 - var(--enter)*.6)}
 [data-motion="split-compare"] .token{flex:1 1 40%;translate:calc(var(--enter)*-150px) 0}
 [data-motion="split-compare"] .token:nth-child(even){translate:calc(var(--enter)*150px) 0}
 [data-motion="orbit-detail"] #scene-tokens{justify-content:center;rotate:calc(var(--progress)*35deg - 15deg)}
 [data-motion="timeline-path"] #scene-tokens{border-bottom:5px solid;translate:calc(var(--enter)*60%) 0}
 [data-motion="grid-explode"] #scene-tokens{display:grid;grid-template-columns:1fr 1fr;gap:calc(12px + var(--progress)*40px)}
 [data-motion="book-close"] #scene-body{scale:calc(1 - var(--progress)*.12);text-align:center}
 `
}
