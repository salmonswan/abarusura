<script lang="ts">
  let { text }: { text: string } = $props()
</script>

<footer>{text}</footer>

<style>
  footer {
    padding: 26px clamp(16px, 4vw, 40px);
    color: var(--mist);
    font-size: 13px;
    line-height: 1.6;
    border-top: 1px solid var(--line);
  }
</style>
