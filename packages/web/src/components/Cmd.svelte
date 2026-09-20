<script lang="ts">
  let {
    label,
    onclick,
    current = false,
    ariaLabel,
  }: {
    label: string;
    onclick: () => void;
    current?: boolean;
    ariaLabel?: string;
  } = $props();
</script>

<button
  type="button"
  class="cmd"
  aria-current={current ? "page" : undefined}
  aria-label={ariaLabel}
  {onclick}
>
  {label}
</button>
