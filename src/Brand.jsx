import React, { useEffect, useRef } from 'react'

export default function Brand() {
  const brand = useRef(null)
  useEffect(() => animateBrand(brand.current), [])

  return (
    <div ref={brand} className="brand" tabIndex={0} aria-describedby="credits">
      <svg className="brand-icon" aria-hidden="true" viewBox="0 0 64 64" fill="none">
        <g transform="translate(32 32) rotate(-12) scale(0.84) translate(-32 -32)">
          <rect
            x="3.5"
            y="3.5"
            width="57"
            height="57"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinejoin="miter"
          />
          <path d="M3.5 20h57M20 3.5v57" stroke="currentColor" strokeWidth="7" />
          <path
            d="M40.25 27c3.05 0 5.48 2.52 5.2 5.57L41.6 41.7c-.12.87-.6 1.4-1.35 1.4s-1.23-.53-1.35-1.4L35.05 32.57c-.28-3.05 2.15-5.57 5.2-5.57z"
            fill="currentColor"
          />
          <circle cx="40.25" cy="49.6" r="3.9" fill="currentColor" />
        </g>
      </svg>
      <div>
        <h2 className="wordmark" aria-label="SmartTables">
          <span className="wordmark-prefix" aria-hidden="true">
            <span className="smart">
              <span>S</span>
              <span>mar</span>
              <span>t</span>
            </span>
            <span className="dart">Dart</span>
          </span>
          <span>Tables</span>
        </h2>
        Made by Nick Dart
      </div>
      <div id="credits" role="tooltip">
        with help from the robots
      </div>
    </div>
  )
}

function animateBrand(brand) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const wordDuration = 560
  const rockDuration = 800
  const landing = 0.52
  const tracks = []
  function track(element, frames, duration = wordDuration) {
    const animation = element.animate(frames, { duration, fill: 'both' })
    animation.pause()
    tracks.push({ animation, duration })
  }

  // Contact starts at the S and t. The shorter letters meet Dart a little later.
  for (const part of brand.querySelectorAll('.smart span')) {
    const contact = part.matches(':nth-child(2)') ? 0.39 : 0.34
    track(part, [
      { offset: 0, transform: 'scaleY(1)' },
      { offset: contact, transform: 'scaleY(1)' },
      { offset: landing, transform: 'scaleY(0)' },
      { offset: 1, transform: 'scaleY(0)' },
    ])
  }
  track(brand.querySelector('.dart'), [
    { transform: 'translateY(-2em)', easing: 'cubic-bezier(.33,0,.67,.62)' },
    { offset: 0.34, transform: 'translateY(-.74em)' },
    { offset: landing, transform: 'translateY(0)' },
    { offset: 0.62, transform: 'scale(1.05, .79)', easing: 'ease-out' },
    { offset: 0.76, transform: 'scale(.98, 1.07)' },
    { offset: 0.88, transform: 'scale(1.01, .97)' },
    { transform: 'scale(1)' },
  ])
  // Start at impact, then let the icon swing a little longer than the letters.
  track(
    brand.querySelector('.brand-icon'),
    [
      { offset: 0, transform: 'rotate(0deg)' },
      { offset: (landing * wordDuration) / rockDuration, transform: 'rotate(0deg)', easing: 'ease-out' },
      { offset: 0.5, transform: 'rotate(-11deg)', easing: 'ease-in-out' },
      { offset: 0.73, transform: 'rotate(6deg)', easing: 'ease-in-out' },
      { offset: 0.9, transform: 'rotate(-4deg)', easing: 'ease-out' },
      { transform: 'rotate(-2deg)' },
    ],
    rockDuration,
  )

  let releaseTimer
  function sync(event) {
    if (event?.type === 'mouseenter') {
      clearTimeout(releaseTimer)
      releaseTimer = undefined
    } else if (event?.type === 'mouseleave') {
      releaseTimer = setTimeout(() => {
        releaseTimer = undefined
        sync()
      }, 1500)
    }
    const active = releaseTimer !== undefined || brand.matches(':hover, :focus-visible')
    brand.toggleAttribute('data-active', active)
    for (const { animation, duration } of tracks) {
      const target = active ? duration : 0
      if (motion.matches) {
        animation.pause()
        animation.currentTime = target
      } else if (animation.currentTime !== target || animation.playState === 'running') {
        animation.updatePlaybackRate(active ? 1 : -1)
        animation.play()
      }
    }
  }
  const events = ['mouseenter', 'mouseleave', 'focus', 'blur']
  for (const event of events) brand.addEventListener(event, sync)
  motion.addEventListener('change', sync)
  if (brand.matches(':hover, :focus-visible')) sync()
  return () => {
    clearTimeout(releaseTimer)
    brand.removeAttribute('data-active')
    for (const event of events) brand.removeEventListener(event, sync)
    motion.removeEventListener('change', sync)
    for (const { animation } of tracks) animation.cancel()
  }
}
