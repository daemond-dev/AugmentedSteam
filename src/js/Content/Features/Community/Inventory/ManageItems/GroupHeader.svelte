<script lang="ts">
    import MissingCards from "@Content/Modules/Community/MissingCards";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import type UserInterface from "@Content/Modules/User/UserInterface";

    interface Props {
        user: UserInterface,
        title: string,
        appid: number|null, // null when it's not a game
        owned: string[], // different normal cards the user has
        levels: Record<string, number>,
        setSizes: Map<number, number>,
        onload: () => void
    }

    let { user, title, appid, owned, levels, setSizes, onload }: Props = $props();

    let missing: string[]|null = $state(null);
    let isLoading: boolean = $state(false);
    let error: string|null = $state(null);

    const level = $derived(appid === null ? undefined : levels[appid]);
    const setSize = $derived(appid === null ? undefined : setSizes.get(appid));
    const ownedKey = $derived(owned.join("|"));

    $effect(() => {
        // Names from before a refresh could be of cards that aren't missing anymore
        void ownedKey;
        missing = null;
        error = null;
    });

    async function showMissing(): Promise<void> {
        isLoading = true;
        error = null;
        try {
            missing = await MissingCards.get(user, appid!, ownedKey);
            onload();
        } catch (e) {
            console.error(e);
            error = e instanceof RateLimitError
                ? e.message
                : "Couldn't load the missing cards. Wait a minute, then try again.";
        }
        isLoading = false;
    }
</script>


<header>
    <h3>{title}</h3>
    {#if appid !== null && owned.length > 0}
        <span>
            You have {owned.length}{setSize ? ` of ${setSize}` : ""} {(setSize ?? owned.length) === 1 ? "card" : "cards"}{level === undefined ? "" : `, badge level ${level}`}
        </span>
        {#if missing}
            <span>{missing.length > 0 ? `Missing: ${missing.join(", ")}` : "No cards missing"}</span>
        {:else if !setSize || owned.length < setSize}
            <button type="button" class="btn_grey_grey btn_small" class:btn_disabled={isLoading} disabled={isLoading}
                    title="Sends Steam one request." onclick={showMissing}>
                <span>{isLoading ? "Loading…" : "Show missing cards"}</span>
            </button>
        {/if}
        {#if error}
            <span class="error" role="alert">{error}</span>
        {/if}
    {/if}
</header>


<style>
    header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
        margin-bottom: 8px;
    }

    h3 {
        margin: 0;
        color: #ffffff;
        font-size: 16px;
        font-weight: 500;
    }

    .error {
        color: #ffb3b3;
    }
</style>
