<script lang="ts">
  import Cmd from "../Cmd.svelte";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store, title }: { store: TicketStore; title: string } = $props();
</script>

<p class="line">
  <span>{title}</span>
  <Cmd label="Close" onclick={() => store.closeOverlay()} />
</p>
