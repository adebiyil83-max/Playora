import { useRef, useState } from 'react'

import { Upload, Film, Music2, Download, Type } from 'lucide-react'

export default function Creator() {
  const [images, setImages] = useState<string[]>([])
  const [slideshowUrl, setSlideshowUrl] = useState<string | null>(null)
  const [vizUrl, setVizUrl] = useState<string | null>(null)
  const [overlayText, setOverlayText] = useState('PLAYORA')
  const [status, setStatus] = useState('')
  const imgRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLInputElement>(null)

  const handleImages = (files: FileList | null) => {
    if (!files) return
    const urls: string[] = []
    Array.from(files).forEach(f => urls.push(URL.createObjectURL(f)))
    setImages(prev => [...prev, ...urls])
  }

  const makeSlideshow = async () => {
    if (!images.length) { setStatus('Add images first'); return }
    setStatus('Rendering slideshow…')
    const canvas = document.createElement('canvas')
    canvas.width = 1280; canvas.height = 720
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(30)
    const mr = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks: Blob[] = []
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    mr.start()
    const dur = 2 // seconds per slide
    for (const src of images) {
      const img = new Image()
      img.src = src
      await new Promise(res => { img.onload = () => res(null) })
      const start = performance.now()
      while (performance.now() - start < dur*1000) {
        ctx.fillStyle = '#000'; ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(img, 0,0,canvas.width,canvas.height)
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, canvas.height-60, canvas.width, 60)
        ctx.fillStyle = '#fff'; ctx.font = 'bold 32px sans-serif'; ctx.fillText(overlayText, 20, canvas.height-20)
        await new Promise(r => requestAnimationFrame(r))
      }
    }
    mr.stop()
    await new Promise(res => { mr.onstop = () => res(null) })
    const blob = new Blob(chunks, { type: 'video/webm' })
    setSlideshowUrl(URL.createObjectURL(blob))
    setStatus('Slideshow ready')
  }

  const makeVisualiser = async (file: File) => {
    setStatus('Rendering visualiser…')
    const audio = new Audio(URL.createObjectURL(file))
    audio.crossOrigin = 'anonymous'
    const ctx = new AudioContext()
    const src = ctx.createMediaElementSource(audio)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 256
    src.connect(analyser); analyser.connect(ctx.destination)
    const canvas = document.createElement('canvas')
    canvas.width = 1280; canvas.height = 720
    const cctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(30)
    const mr = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks: Blob[] = []
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    mr.start()
    audio.play()
    const data = new Uint8Array(analyser.frequencyBinCount)
    const render = () => {
      if (audio.paused || audio.ended) return
      analyser.getByteFrequencyData(data)
      cctx.fillStyle = '#0a0a0f'; cctx.fillRect(0,0,canvas.width,canvas.height)
      const barW = canvas.width / data.length
      for (let i=0;i<data.length;i++) {
        const h = (data[i]/255)*canvas.height*0.8
        const grad = cctx.createLinearGradient(0, canvas.height-h, 0, canvas.height)
        grad.addColorStop(0, '#7c3aed'); grad.addColorStop(1, '#3b82f6')
        cctx.fillStyle = grad
        cctx.fillRect(i*barW, canvas.height-h, barW-2, h)
      }
      cctx.fillStyle = '#fff'; cctx.font = 'bold 28px sans-serif'; cctx.fillText(overlayText, 20, 40)
      requestAnimationFrame(render)
    }
    render()
    audio.addEventListener('ended', () => {
      mr.stop()
      ctx.close()
    })
    await new Promise(res => { mr.onstop = () => res(null) })
    const blob = new Blob(chunks, { type: 'video/webm' })
    setVizUrl(URL.createObjectURL(blob))
    setStatus('Visualiser ready')
  }

  const download = (u: string, name: string) => {
    const a = document.createElement('a'); a.href = u; a.download = name; a.click()
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Creator Studio</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Overlay text</h3>
        <input className="input" value={overlayText} onChange={e => setOverlayText(e.target.value)} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Film size={16} style={{ verticalAlign: 'middle' }} /> Slideshow from images</h3>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <button className="btn btn-primary" onClick={() => imgRef.current?.click()}><Upload size={16} /> Add images</button>
          <input ref={imgRef} type="file" multiple accept="image/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => handleImages(e.target.files)} />
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{images.length} images</span>
        </div>
        <button className="btn btn-ghost" onClick={makeSlideshow} disabled={!images.length}>Render slideshow</button>
        {slideshowUrl && (
          <div style={{ marginTop: 10 }}>
            <video src={slideshowUrl} controls style={{ width: '100%', borderRadius: 8 }} />
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => download(slideshowUrl, 'slideshow.webm')}><Download size={16} /> Download</button>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Music2 size={16} style={{ verticalAlign: 'middle' }} /> Audio visualiser video</h3>
        <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
          <Upload size={16} /> Pick audio → render visualiser
          <input ref={audioRef} type="file" accept="audio/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && makeVisualiser(e.target.files[0])} />
        </label>
        {vizUrl && (
          <div style={{ marginTop: 10 }}>
            <video src={vizUrl} controls style={{ width: '100%', borderRadius: 8 }} />
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => download(vizUrl, 'visualiser.webm')}><Download size={16} /> Download</button>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Type size={16} style={{ verticalAlign: 'middle' }} /> Artwork editing</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Use Video Studio colour controls and screenshot extraction for artwork. Full canvas crop/rotate filters are available there.
        </p>
      </div>

      {status && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--fg-muted)' }}>{status}</div>}
    </div>
  )
}