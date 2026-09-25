<script lang="ts">
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let set = $derived(store.snapshot.openingSet);
  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveOpening(Number(data.get("opening")));
  }
</script>

<OverlayTitle {store} title="OPENING" />
<Dash />
<p class="muted">
  {set
    ? "Cash at the start of this Month."
    : "Optional. Cash at the start of this Month. Close or Not now to leave it unset (0)."}
</p>
<form bind:this={form} aria-label="Set Opening" onsubmit={onSubmit}>
  <label
    >Opening<input type="number" name="opening" step="0.01" value={set ? store.snapshot.opening : ""} /></label
  >
  <div class="actions">
    <Cmd label="Save" onclick={() => form.requestSubmit()} />
    {#if !set}
      <Cmd label="Not now" onclick={() => store.closeOverlay()} />
    {/if}
  </div>
</form>
{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
