const el = id => document.getElementById(id)
const clip = document.querySelector('video')
;(()=>{
const c=window.releaseConfig || {}
const box=el('release')
el('getMac').onclick=()=>el('purchase').showModal()
async function request(route,data={},token=''){
  const response=await fetch('/api/wfw/v1/'+route,{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(data)})
  if(!response.ok) throw Error()
  return response
}
async function download(token){
  const response=await request('download',{version:c.version},token)
  const data=await response.arrayBuffer()
  const digest=await crypto.subtle.digest('SHA-256',data)
  if(data.byteLength!==c.bytes || hex(digest)!==c.sha256) throw Error()
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data]))
  a.download='WorkFromWallpaper-'+c.version+'.dmg'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
const hex=data=>Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('')
async function start(){
  if(c.mode!=='sale'||!c.notarized||location.protocol!=='https:'||!c.support||!c.retention||
     !c.version||!c.bytes||!/^[a-f0-9]{64}$/.test(c.sha256))return
  el('contact').textContent=c.support
  el('retention').textContent=c.retention+' Creem processes payments. We use an email identifier, order status and device IDs for activation and recovery. Contact support to request deletion.'
  el('offer').append(' Contact support within 7 days of purchase to request a full refund. Your statutory rights are unaffected.')
  const offer=await request('offer').then(r=>r.json()).catch(()=>null)
  const price=offer?.status==='open' && [299,499].includes(offer.cents)?offer.cents:0
  const launch=el('schedule').textContent
  const deadline=price===299 ? new Date((offer.start+14*86400)*1000) : null
  el('amount').textContent=price===499?'$4.99 USD':'$2.99 USD'
  el('schedule').textContent=deadline?'Until '+deadline.toLocaleDateString('en-US',{month:'short',day:'numeric'})+', then $4.99':price?'Pay once · All 12 places':launch
  if(!price)el('amount').append(' · '+(offer?'Coming soon':'Sales unavailable'))
  else if(!sessionStorage.wfw)el('getMac').textContent='Buy & download'
  box.textContent=deadline?'$2.99 USD until '+deadline.toUTCString()+', then $4.99.':price?'$4.99 USD.':'$2.99 USD for the first 14 days after launch, then $4.99. '+(offer?'Sales haven’t started yet.':'Purchases are currently unavailable.')
  box.append(' Requires Apple silicon and macOS 14 or later.')
  if(!/Macintosh/.test(navigator.userAgent)||navigator.maxTouchPoints>0){
    box.append(' Open on a compatible Mac to download.')
    return
  }
  if(!offer)return
  const status=document.createElement('div')
  function action(label,fn){
    const button=document.createElement('button')
    button.textContent=label
    button.onclick=async()=>{
      button.disabled=true
      status.textContent='Checking…'
      try{status.textContent=await fn()}
      catch{status.textContent='Couldn’t verify. Try again or contact support. If charged, use your purchase email instead of paying again.'}
      finally{button.disabled=false}
    }
    box.append(button)
    return button
  }
  function pending(){
    action('Download after payment',async()=>{
      await download(sessionStorage.wfw)
      return 'Download started. Restore by email in the app.'
    })
  }
  if(sessionStorage.wfw)pending()
  if(price){
    const buy=action('Buy for Mac · $'+(price/100).toFixed(2),async()=>{
      const session=hex(crypto.getRandomValues(new Uint8Array(32)))
      const order=await request('checkout',{session,product:'wfw-v1'}).then(r=>r.json())
      if(order.cents!==price)return 'Price changed. Reload before purchasing.'
      if(order.status!=='pending'||new URL(order.checkout).origin!=='https://www.creem.io')throw Error()
      const previous=sessionStorage.wfw
      sessionStorage.wfw=session
      buy.hidden=true
      buy.style.display='none'
      if(!previous)pending()
      const a=document.createElement('a')
      a.href=order.checkout
      a.target='_blank'
      a.rel='noopener noreferrer'
      a.textContent='Continue to secure checkout'
      buy.after(a)
      a.click()
      return 'Return here after payment to download.'
    })
    buy.id='buy'
    if(sessionStorage.wfw)buy.textContent='Start a new purchase · $'+(price/100).toFixed(2)
  }
  const email=document.createElement('input'),code=document.createElement('input')
  email.type='email'
  email.placeholder='Purchase email'
  code.placeholder='6-digit email code'
  code.inputMode='numeric'
  box.append(document.createElement('br'),'Already paid?',document.createElement('br'),email)
  action('Email me a code',async()=>{
    await request('restore/request',{email:email.value})
    code.hidden=confirm.hidden=false
    confirm.style.display='flex'
    return 'Check your purchase inbox. Codes expire in five minutes.'
  })
  box.append(code)
  const confirm=action('Verify and download',async()=>{
    const {grant}=await request('restore/confirm',{email:email.value,code:code.value}).then(r=>r.json())
    if(!grant)throw Error()
    await download(grant)
    return 'Download started.'
  })
  code.hidden=true
  confirm.style.display='none'
  box.append(status)
}
start()
})()
