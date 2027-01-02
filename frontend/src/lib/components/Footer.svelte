<script lang="ts">
  let { text }: { text: string } = $props()
</script>

<footer>{text}</footer>

<style>
  footer {
    padding: var(--space-3) var(--page-gutter);
    color: var(--mist);
    font-size: 13px;
    line-height: 1.6;
    border-top: 1px solid var(--line);
  }
</style>
