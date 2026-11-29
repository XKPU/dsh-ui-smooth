/**
 * Keep the page running while it is not in front.
 *
 * Chromium backgrounds a renderer whose window is hidden or covered: timers
 * fall to one tick a second and frames stop, so a streamed answer piles up and
 * lands in one burst when the reader returns. A page holding an active media
 * stream is treated as doing work and kept out of that, so this feeds a tiny
 * canvas capture into a hidden video element. The canvas is two pixels of one
 * pixel of changing colour, and the element has neither sound nor size.
 */

const CANVAS_PX = 2
const FRAME_HZ = 1
const PROBE_MS = 500

function createKeepAwake() {
	let video = null
	let stream = null
	let painter = 0
	let probe = 0
	let last = 0
	let worst = 0
	let frame = 0

	const start = () => {
		if (video !== null) return false
		if (typeof HTMLCanvasElement !== 'function' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false
		try {
			const surface = document.createElement('canvas')
			surface.width = CANVAS_PX
			surface.height = CANVAS_PX
			const context = surface.getContext('2d')
			const capture = surface.captureStream(FRAME_HZ)
			const element = document.createElement('video')
			element.muted = true
			element.playsInline = true
			element.autoplay = true
			element.srcObject = capture
			element.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'
			;(document.body ?? document.documentElement).appendChild(element)
			element.play().catch(() => {})
			video = element
			stream = capture
			painter = setInterval(() => paint(context), 1000 / FRAME_HZ)
			probe = setInterval(tick, PROBE_MS)
			paint(context)
			return true
		} catch (reason) {
			stop()
			return false
		}
	}

	function paint(context) {
		if (context === null) return
		frame = (frame + 1) % 2
		context.fillStyle = frame === 0 ? '#000000' : '#010101'
		context.fillRect(0, 0, CANVAS_PX, CANVAS_PX)
		if (video !== null && video.paused) video.play().catch(() => {})
	}

	function tick() {
		const now = performance.now()
		if (last !== 0) worst = Math.max(worst, Math.round(now - last))
		last = now
	}

	const stop = () => {
		if (video === null) return false
		clearInterval(painter)
		clearInterval(probe)
		try {
			video.pause()
			video.srcObject = null
			video.remove()
			for (const track of stream?.getTracks?.() ?? []) track.stop()
		} catch (reason) {
			/* a detached element has nothing left to release */
		}
		video = null
		stream = null
		painter = 0
		probe = 0
		last = 0
		worst = 0
		return true
	}

	return {
		start,
		stop,
		status: () => ({
			active: video !== null,
			state: video === null ? 'idle' : video.paused ? 'paused' : 'playing',
			/** Longest wait a 500ms timer has actually had: ~500 means the page is not throttled. */
			gap: worst
		})
	}
}

module.exports = { createKeepAwake }
