<script lang="ts">
  let { text }: { text: string } = $props();

  // An S curve that holds, then snaps over to face the other way
  const curve = (dir: 1 | -1) => {
    const k = 8;
    const lo = 1 / (1 + Math.exp(k));
    const points: string[] = [];
    for (let i = 0; i <= 40; i++) {
      const x = 0.125 + (2.75 * i) / 40;
      let s = (1 / (1 + Math.exp((-k * (x - 1.5)) / 1.375)) - lo) / (1 - 2 * lo);
      if (dir < 0) s = 1 - s;
      points.push(`${Math.round(x * 1000) / 1000} ${Math.round((0.875 - 0.75 * s) * 1000) / 1000}`);
    }
    return 'M ' + points.join(' ');
  };
  const values = [curve(1), curve(-1), curve(1)].join(';');
</script>

<div class="loader">
  {text}
  <svg viewBox="0 0 3 1" width="3em" height="1em">
    <path fill="none" stroke="currentColor" stroke-width="0.25" stroke-linecap="round">
      <animate
        attributeName="d"
        dur="2s"
        repeatCount="indefinite"
        {values}
        keyTimes="0;0.5;1"
        calcMode="spline"
        keySplines="1 0 0 1;1 0 0 1"
      />
    </path>
  </svg>
</div>

<style>
  .loader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
</style>
