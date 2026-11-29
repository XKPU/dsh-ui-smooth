/**
 * Keep the page running while it is not in front.
 *
 * Chromium backgrounds a renderer whose window is hidden or covered: timers
 * fall to one tick a second and frames stop, so a streamed answer piles up and
 * lands in one burst when the reader returns. A page holding an active WebRTC
 * connection is exempt from that, so this opens one between two peers living on
 * the page itself — a data channel that carries a keep-alive and nothing else.
 * No camera, no microphone, no sound.
 */

const PING_MS = 20000
const PROBE_MS = 500

function createKeepAwake() {
	let offerer = null
	let answerer = null
	let channel = null
	let ping = 0
	let probe = 0
	let last = 0
	let worst = 0
	/** Candidates the answerer produced before it had the offer to attach them to. */
	const early = []

	const start = () => {
		if (offerer !== null) return false
		if (typeof RTCPeerConnection !== 'function') return false
		try {
			const a = new RTCPeerConnection({ iceServers: [] })
			const b = new RTCPeerConnection({ iceServers: [] })
			a.onicecandidate = (event) => {
				if (event.candidate !== null) b.addIceCandidate(event.candidate).catch(() => {})
			}
			b.onicecandidate = (event) => {
				if (event.candidate === null) return
				if (b.remoteDescription === null) {
					early.push(event.candidate)
					return
				}
				a.addIceCandidate(event.candidate).catch(() => {})
			}
			offerer = a
			answerer = b
			channel = a.createDataChannel('keep-awake')
			connect(a, b).catch(() => {})
			ping = setInterval(() => {
				if (channel?.readyState === 'open') channel.send('keep-awake')
			}, PING_MS)
			probe = setInterval(tick, PROBE_MS)
			return true
		} catch (reason) {
			stop()
			return false
		}
	}

	async function connect(a, b) {
		const offer = await a.createOffer()
		await a.setLocalDescription(offer)
		await b.setRemoteDescription(offer)
		for (const candidate of early.splice(0)) a.addIceCandidate(candidate).catch(() => {})
		const answer = await b.createAnswer()
		await b.setLocalDescription(answer)
		await a.setRemoteDescription(answer)
	}

	function tick() {
		const now = performance.now()
		if (last !== 0) worst = Math.max(worst, Math.round(now - last))
		last = now
	}

	const stop = () => {
		if (offerer === null) return false
		clearInterval(ping)
		clearInterval(probe)
		try {
			channel?.close()
			offerer.close()
			answerer.close()
		} catch (reason) {
			/* a closed peer has nothing left to release */
		}
		offerer = null
		answerer = null
		channel = null
		ping = 0
		probe = 0
		last = 0
		worst = 0
		early.length = 0
		return true
	}

	return {
		start,
		stop,
		status: () => ({
			active: offerer !== null,
			state: offerer === null ? 'idle' : offerer.connectionState,
			/** Longest wait a 500ms timer has actually had: ~500 means the page is not throttled. */
			gap: worst
		})
	}
}

module.exports = { createKeepAwake }
