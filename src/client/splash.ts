import {requestExpandedMode} from '@devvit/web/client'
import {dayInfo} from '../shared/day.ts'
import {Junction, LEVEL1} from './engine.ts'
import {fetchInit} from './fetch.ts'

const canvas = document.getElementById('cv') as HTMLCanvasElement
const stage = document.getElementById('stage') as HTMLElement
const startBtn = document.getElementById('start-btn') as HTMLButtonElement

// The feed card shows the road with live traffic behind the title.
const day = dayInfo(Date.now())
const engine = new Junction(canvas, stage)

const dayline = document.getElementById('dayline')
const rule = document.getElementById('rule')
if (dayline)
  dayline.textContent = `Shift #${day.dayNum} · new traffic every day`
if (rule) rule.textContent = `Level ${LEVEL1.num} · ${LEVEL1.rules}`

// The riders in the feed card are the player and the top wardens too.
// The badge shows how many wardens played today (hidden at 0 or offline).
void fetchInit().then(init => {
  if (!init) return
  engine.setAvatars(init.riders, init.avatar)
  const badge = document.getElementById('badge')
  const players = document.getElementById('players')
  const pword = document.getElementById('pword')
  if (badge && players && pword && init.players > 0) {
    players.textContent = init.players.toLocaleString('en-US')
    pword.textContent = init.players === 1 ? 'warden' : 'wardens'
    badge.hidden = false
  }
})

// Save battery: draw only while the post is on screen.
const io = new IntersectionObserver(entries => {
  for (const e of entries) engine.setPaused(!e.isIntersecting)
})
io.observe(stage)
document.addEventListener('visibilitychange', () =>
  engine.setPaused(document.hidden),
)

startBtn.addEventListener('click', ev => requestExpandedMode(ev, 'game'))
