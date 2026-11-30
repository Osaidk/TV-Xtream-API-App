// Navigation helpers used by several screens.
import { ctx } from '../ctx.js';
import { store } from '../storage.js';
import { toast } from '../ui.js';
import { PlayerScreen } from './player.js';
import { MovieScreen } from './movie.js';
import { SeriesScreen } from './series.js';

export function playLive(list, index, catId) {
  ctx.router.push(new PlayerScreen({ mode: 'live', list, index, catId }));
}

// list: movies or episodes (episodes carry series info for "continue watching")
export function playVod(list, index, startMs) {
  ctx.router.push(new PlayerScreen({ mode: 'vod', list, index, startMs: startMs || 0 }));
}

export function openDetails(item) {
  if (item.kind === 'movie') ctx.router.push(new MovieScreen(item));
  else if (item.kind === 'series') ctx.router.push(new SeriesScreen(item));
}

export function episodeMeta(series, ep) {
  return {
    kind: 'episode', id: ep.id, ext: ep.ext, num: ep.num, season: ep.season, title: ep.title,
    seriesId: series.id, seriesName: series.name, poster: series.poster, name: series.name + ' S' + ep.season + 'E' + ep.num,
  };
}

// Resume an episode from "Continue watching": load the season so the next episode can auto-play.
export async function resumeEpisode(meta, posSec) {
  try {
    const info = await ctx.api.seriesInfo(meta.seriesId);
    const season = info.seasons.find((s) => s.num === meta.season);
    const eps = season ? season.episodes.map((e) => episodeMeta(info, e)) : [meta];
    const idx = Math.max(0, eps.findIndex((e) => String(e.id) === String(meta.id)));
    playVod(eps, idx, posSec * 1000);
  } catch (e) {
    playVod([meta], 0, posSec * 1000);
  }
}

export function toggleFav(kind, item) {
  const on = store.toggleFavorite(kind, item);
  toast(on ? '★ Added to favorites' : 'Removed from favorites');
  return on;
}
