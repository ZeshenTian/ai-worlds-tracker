const places = [
  ['alpine','Alpine Express'], ['orbital','Orbital Station'], ['abyss','Deep Sea Lab'],
  ['snow','Snowbound Cabin'], ['magic','Wizard’s Library'], ['tokyo','Rainy Tokyo'],
  ['yard','Grandma’s Garden'], ['haven','The Safe House'], ['palace','Palace Study'],
  ['sky','Cloud Observatory'], ['paris','Paris Café'], ['yacht','Mediterranean Yacht']
]
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const track = el('track'), viewer = el('viewer'), theater = el('theater')
const wrap = n => (n + places.length) % places.length
const src = (i,view) => 'worlds/'+places[i][0]+'-'+view+'.jpg'
let current = 0, view = '1-seat', paused = reduced.matches

function introFrame(t) {
  const canvas = el('intro').querySelector('canvas')
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0,0,700,700)
  ctx.strokeStyle = '#c1ddff50'
  for(let i=0;i<30;i++) {
    const a = i*Math.PI/30
    ctx.beginPath()
    ctx.ellipse(350,350,Math.abs(346*Math.cos(a+t/3400)),346,0,0,Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(350,350+346*Math.cos(a),346*Math.sin(a),12*Math.sin(a),0,0,Math.PI*2)
    ctx.stroke()
  }
  if(t<1650) requestAnimationFrame(now=>introFrame(now-start))
}
const start = performance.now()
if(!reduced.matches) introFrame(0)

// Refract each panorama once. The carousel animates the cached canvases.
function fillBall(canvas,i) {
  if(canvas.width===840) return
  canvas.width=canvas.height=840
  const image = new Image()
  image.onload = () => {
    const ctx = canvas.getContext('2d')
    const w = 840, r = w/2
    ctx.drawImage(image,0,0,w,w)
    const pixels = ctx.getImageData(0,0,w,w).data
    const output = ctx.createImageData(w,w)
    for(let y=0;y<w;y++) for(let x=0;x<w;x++) {
      const dx=x-r, dy=y-r, d=Math.hypot(dx,dy)/r
      if(d>1) continue
      const k=d ? Math.asin(d)/d : 1
      const u=Math.round(r+dx*k*.635), v=Math.round(r+dy*k*.635)
      const from=4*(v*w+u), to=4*(y*w+x)
      for(let c=0;c<3;c++) output.data[to+c]=pixels[from+c]
      output.data[to+3]=255
    }
    ctx.putImageData(output,0,0)
  }
  image.src=src(i,'3-window')
}
const balls = places.map(([,name],i)=>{
  const b=document.createElement('button'), dot=document.createElement('button')
  b.className='ball'
  b.innerHTML='<canvas></canvas><span class="label">'+name+'<small>Explore ↗</small></span>'
  b.onclick=()=> i===current ? openPlace() : select(i)
  dot.setAttribute('aria-label',name)
  dot.onclick=()=>select(i)
  track.append(b)
  el('dots').append(dot)
  return {b,dot}
})
function select(i) {
  current=wrap(i)
  const narrow=matchMedia('(max-width:800px)').matches
  balls.forEach(({b,dot},j)=>{
    const delta=wrap(j-current+6)-6, n=Math.abs(delta)
    const x=Math.sign(delta)*((narrow?.83:.87)+.63*(n-1))
    b.style.setProperty('--x',x)
    b.style.setProperty('--s',n?.55:1)
    b.hidden=n>3
    b.tabIndex=n?-1:0
    b.classList.toggle('active',!n)
    b.setAttribute('aria-label',(n?'Select ':'Explore ')+places[j][1])
    dot.setAttribute('aria-current',String(!n))
    if(n<=3) fillBall(b.firstChild,j)
  })
  if(viewer.open) showView('1-seat')
}
select(0)
matchMedia('(max-width:800px)').addEventListener('change',()=>{if(!viewer.open) select(current)})
document.querySelector('.prev').onclick=()=>select(current-1)
document.querySelector('.next').onclick=()=>select(current+1)
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]:not(#viewer)') || !['ArrowLeft','ArrowRight'].includes(e.key)) return
  e.preventDefault()
  const focused=track.contains(document.activeElement)
  select(current+(e.key==='ArrowRight'?1:-1))
  if(focused) balls[current].b.focus({preventScroll:true})
})
let down
track.onpointerdown=e=>{down=e.clientX}
track.onpointercancel=()=>{down=undefined}
track.onpointerup=e=>{
  if(down===undefined || Math.abs(e.clientX-down)<40) return
  select(current+(e.clientX<down?1:-1))
  down=undefined
  const block=event=>event.stopPropagation()
  track.addEventListener('click',block,{capture:true,once:true})
  setTimeout(()=>track.removeEventListener('click',block,true),350)
}

function showView(next) {
  view=next
  const scene=el('scene')
  scene.src=src(current,view)
  scene.style.visibility='hidden'
  scene.alt=places[current][1]+' '+view.split('-')[1]+' preview'
  el('place').textContent=places[current][1]
  el('walk').textContent=view==='3-window'?'Back to desk':'Walk In ↗'
  el('light').textContent=view==='6-night'?'Day':'Night'
  scene.onload=()=>{
    const pan=el('pan')
    pan.scrollLeft=(pan.scrollWidth-pan.clientWidth)/2
    scene.style.visibility='visible'
    if(!reduced.matches) el('pan').animate([{opacity:.4,scale:'.94'},{opacity:1,scale:'1'}],{duration:450})
  }
}
function openPlace(){
  viewer.showModal()
  showView('1-seat')
  syncFilm()
}
el('walk').onclick=()=>showView(view==='3-window'?'1-seat':'3-window')
el('light').onclick=()=>showView(view==='6-night'?'1-seat':'6-night')
el('random').onclick=()=>select(current+1+Math.floor(Math.random()*11))
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close())
viewer.onclose=()=>{
  select(current)
  balls[current].b.focus({preventScroll:true})
  syncFilm()
}

function syncFilm(){
  if(theater.open) return
  if(paused || viewer.open) clip.pause()
  else clip.play().catch(()=>{paused=true;updatePause()})
  updatePause()
}
function updatePause(){
  el('pause').textContent=paused?'▶':'Ⅱ'
  el('pause').setAttribute('aria-label',paused?'Play preview':'Pause preview')
}
el('pause').onclick=()=>{paused=!paused;syncFilm()}
el('expand').onclick=()=>{
  theater.append(clip)
  theater.showModal()
  clip.controls=true
  clip.loop=false
  clip.currentTime=0
  clip.muted=false
  clip.play().catch(()=>{})
}
theater.onclose=()=>{
  clip.muted=true
  clip.controls=false
  clip.loop=true
  el('film').prepend(clip)
  syncFilm()
}
syncFilm()

const panorama=el('pan')
let drag
panorama.onpointerdown=e=>{
  if(!e.isPrimary || panorama.scrollWidth<=panorama.clientWidth) return
  panorama.setPointerCapture(e.pointerId)
  drag={x:e.clientX,left:panorama.scrollLeft}
}
panorama.onpointermove=e=>{
  if(drag && panorama.hasPointerCapture(e.pointerId))
    panorama.scrollLeft=drag.left+drag.x-e.clientX
}
panorama.onlostpointercapture=()=>{drag=null}

document.querySelectorAll('[data-panel]').forEach(button=>{
  button.onclick=()=>el(button.dataset.panel).showModal()
})
function openHelpLink(){
  const id=location.hash.slice(1)
  if(!['install','updates','faq','privacy','terms','help'].includes(id))return
  const target=el(id)
  const panel=target.closest('dialog')
  if(!panel.open)panel.showModal()
  if(target.tagName==='DETAILS'){
    target.open=true
    target.querySelector('summary').focus()
    target.scrollIntoView({block:'nearest'})
  }
  history.replaceState(null,'',location.pathname+location.search)
}
window.addEventListener('hashchange',openHelpLink)
openHelpLink()
