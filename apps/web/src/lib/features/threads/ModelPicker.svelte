<script lang="ts">
  import type { ProviderModel } from "@wiki-agents/contracts/providers/model";
  import { errorMessage, isAbort } from "#lib/api/client.ts";
  import Button from "#lib/ui/primitives/Button.svelte";
  import { listModels, setModel } from "./api.ts";
  import { openThread } from "./open-thread.svelte.ts";

  let { threadId }: { threadId: string } = $props();

  let models = $state<ReadonlyArray<ProviderModel>>([]);
  let current = $state<string | null>(null);
  let busy = $state(false);
  let loading = $state(true);
  let listError = $state<string | undefined>(undefined);
  let switchError = $state<string | undefined>(undefined);

  /** When the list was last asked for, so hovering doesn't ask again straight away. */
  let fetchedAt = 0;
  /** At most this often while you point at the picker. */
  const REFRESH_MS = 10_000;

  const load = (id: string, signal?: AbortSignal) => {
    fetchedAt = Date.now();
    loading = true;
    return listModels(id, signal).then(
      (response) => {
        if (id !== threadId) return;
        loading = false;
        listError = undefined;
        if (response.models.length === 0 && models.length > 0) return;
        models = response.models;
        // Not while a switch is on its way: it would put back the old model.
        if (!busy) current = response.current;
      },
      (failure) => {
        if (isAbort(failure) || id !== threadId) return;
        loading = false;
        listError = errorMessage(failure, "Couldn't list models");
      },
    );
  };

  $effect(() => {
    const controller = new AbortController();
    models = [];
    current = null;
    busy = false;
    listError = undefined;
    switchError = undefined;
    void load(threadId, controller.signal);
    return () => controller.abort();
  });

  /**
   * Asks again when you go to choose: OpenCode can add models after the first answer
   * (a provider that signed in, or one still loading its models).
   */
  const refresh = () => {
    if (Date.now() - fetchedAt >= REFRESH_MS) void load(threadId);
  };

  const choose = async (model: string) => {
    const id = threadId;
    const previous = current;
    current = model;
    busy = true;
    switchError = undefined;
    try {
      const { thread } = await setModel(id, model);
      openThread.updated(thread);
    } catch (failure) {
      if (id !== threadId) return;
      current = previous;
      switchError = errorMessage(failure, "Couldn't switch the model");
    } finally {
      if (id === threadId) busy = false;
    }
  };

  /** Free models first, each group by name. */
  const sorted = $derived([...models].sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name)));
</script>

{#if models.length > 0}
  <select
    class="mono"
    aria-label="Model"
    title="Model, from the next message"
    disabled={busy}
    value={current ?? ""}
    onpointerenter={refresh}
    onfocus={refresh}
    onchange={(event) => void choose(event.currentTarget.value)}
  >
    {#if current === null}<option value="" disabled>Default model</option>{/if}
    <!-- Chosen but not listed (Copilot Auto, which OpenCode doesn't list): still shown as the choice. -->
    {#if current !== null && !models.some((model) => model.id === current)}<option value={current}>{current}</option>{/if}
    {#each sorted as model (model.id)}
      <option value={model.id}>{model.name}{model.free ? " · free" : ""}</option>
    {/each}
  </select>
  {#if switchError}
    <span class="status mono" role="alert" title={switchError}>Model not changed: {switchError}</span>
  {/if}
{:else if loading}
  <span class="status mono" role="status">Loading models…</span>
{:else}
  <span class="status mono" role="status" title={listError}>{listError ? "Models unavailable" : "No models"}</span>
  <Button size="small" aria-label="Retry loading models" onclick={() => void load(threadId)}>Retry</Button>
{/if}

<style>
  select {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 50%;
    height: 28px;
    padding: 0 4px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--ink-2);
    font-size: 11px;
  }
  .status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--ink-3);
  }
</style>
