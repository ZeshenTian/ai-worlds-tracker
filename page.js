const el = id => document.getElementById(id)
const clip = document.querySelector('video'), play = document.querySelector('button')
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) clip.play().catch(()=>{})
play.onclick = () => {
  clip.currentTime=0
  clip.muted=false
  clip.play().catch(()=>{play.textContent='Try playing again'})
  play.textContent='↻ Replay with sound'
}

async function showRelease(c) {
  if (c.local && location.hostname !== '127.0.0.1') return
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.support) || !c.retention) return
  const mail=document.createElement('a')
  mail.href='mailto:'+c.support
  mail.textContent=c.support
  el('contact').replaceChildren(mail)
  el('retention').textContent=c.retention
  if (!['free','sale'].includes(c.mode) || !c.version || !c.bytes || !/^[a-f0-9]{64}$/.test(c.sha256)) return
  const file='WorkFromWallpaper-'+c.version+(c.local?'-local':'-release')+'.dmg'
  if (!c.local && (location.protocol!=='https:' || !c.notarized)) return
  const box=el('release')
  box.textContent=(c.local?'Local test only · ':'')+c.version+' · '+(c.bytes/1e6).toFixed(1)+' MB · Apple silicon · macOS 14+'
  box.append(document.createElement('br'))
  const ua=navigator.userAgent
  if (!/Macintosh/.test(ua) || /Mobile|Android/.test(ua) || navigator.maxTouchPoints>0) {
    box.append('Open this page on a compatible Mac.')
    return
  }
  const info=await navigator.userAgentData?.getHighEntropyValues(['architecture','platformVersion']).catch(()=>null)
  if (info && (info.architecture==='x86' || parseInt(info.platformVersion)<14)) {
    box.append('This Mac appears incompatible. Check About This Mac.')
    return
  }
  const link=document.createElement('a')
  link.href=c.parts?'#install':file
  link.download=file
  link.id='download'
  link.textContent='Download for Mac'
  box.append(link)
  link.onclick=async event=>{
    event.preventDefault()
    if (link.busy) return
    link.busy=true
    link.textContent='Checking download…'
    try {
      const chunks=[]
      for(let i=0;i<(c.parts||1);i++){
        if(c.parts) link.textContent='Downloading '+(i+1)+' of '+c.parts+'…'
        const response=await fetch(c.parts?file+'.'+i:file,{redirect:'error'})
        if (!response.ok) throw Error()
        chunks.push(await response.arrayBuffer())
      }
      link.textContent='Checking download…'
      const image=new Blob(chunks,{type:'application/x-apple-diskimage'})
      const bytes=await image.arrayBuffer()
      const digest=await crypto.subtle.digest('SHA-256',bytes)
      const hash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
      if (bytes.byteLength!==c.bytes || hash!==c.sha256) throw Error()
      const a=document.createElement('a')
      a.href=URL.createObjectURL(image)
      a.download=file
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      link.textContent='Download again'
    } catch { link.textContent='Download failed · Retry or see Support below' }
    finally { link.busy=false }
  }
}
showRelease(window.releaseConfig || {})

function showOffer(c, now = Date.now()) {
  if (c.local && location.hostname !== '127.0.0.1') return
  if (c.mode!=='sale' || !c.refund || !c.retention || !c.support || !c.sha256 || !c.bytes ||
      !Number.isSafeInteger(c.start) || (!c.local && (!c.notarized || location.protocol!=='https:'))) return
  const begin=c.start*1000, end=begin+14*86400000
  const amount=now>=begin && now<end?'2.99':'4.99'
  const iso=t=>new Date(t).toISOString().replace('.000Z',' UTC').replace('T',' ')
  el('offer').textContent='USD '+amount+' once. USD 2.99 from '+iso(begin)+' until '+iso(end)+
    ', normally USD 4.99. Final taxes at checkout. Includes all 12 places, Surprise Me and maintenance updates for this version. Two Macs. Activate online, then use offline for up to 30 days. Refunds and device releases take effect at the next sync. '+c.refund
  const help=document.createElement('p')
  help.textContent='Open Full version & Restore in the latest Mac app to buy. Already paid? Restore with your purchase email, release an old Mac if needed and avoid paying twice.'
  el('offer').append(document.createElement('br'),help)
  if (c.checkout && !c.local) {
    const url=new URL(c.checkout)
    if(url.protocol==='https:' && url.hostname===c.checkoutHost && !url.username && !url.password){
      const link=document.createElement('a')
      link.href=url.href
      link.textContent='Continue to checkout'
      el('offer').append(link)
    }
  }
  el('retention').textContent=c.retention+' Creem processes checkout and billing. The license service uses an email identifier, order status and random Mac IDs for access and recovery. Payment details stay with the processor. Contact support to request deletion.'
}
showOffer(window.releaseConfig || {})
setInterval(()=>showOffer(window.releaseConfig || {}),60000)
