# Measures ICE gathering time and candidate types in headless Chromium.
import asyncio
from playwright.async_api import async_playwright
JS = """async (urls) => {
  const t0 = performance.now(), log = [];
  const pc = new RTCPeerConnection({iceServers: [{urls}]});
  pc.createDataChannel('x', {negotiated: true, id: 0});
  pc.onicecandidate = e => log.push([Math.round(performance.now() - t0), e.candidate ? e.candidate.type + ' ' + e.candidate.address : 'end']);
  await pc.setLocalDescription();
  await new Promise(r => { pc.onicegatheringstatechange = () => pc.iceGatheringState == 'complete' && r(); setTimeout(r, 6000) });
  log.push([Math.round(performance.now() - t0), 'state ' + pc.iceGatheringState]);
  return log;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/chromium")
        pg = await b.new_page()
        await pg.goto("about:blank")
        for u in ['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302','stun:stun.cloudflare.com:3478']: print(u, await pg.evaluate(JS, u))
        await b.close()
asyncio.run(main())
