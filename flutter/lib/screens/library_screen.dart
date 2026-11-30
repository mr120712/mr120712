import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import 'favorites_screen.dart';
import 'player_screen.dart';
import 'playlist_screen.dart';
import 'podcast_detail_screen.dart';
import '../widgets/cover_cache.dart';

/// La libreria: brani scaricati, Preferiti, cronologia, playlist, radio salvate e
/// podcast seguiti. Radio, podcast e file scaricati si riproducono; le altre fonti per
/// ora si mostrano soltanto, e i brani di una fonte rimossa restano elencati ma spenti.
class LibraryScreen extends ConsumerWidget {
  const LibraryScreen({super.key});

  Future<void> _refresh(WidgetRef ref) async {
    ref.invalidate(libraryProvider);
    ref.invalidate(collectionsProvider);
    ref.invalidate(downloadsProvider);
    await Future.wait([
      ref.read(libraryProvider.future).catchError((_) => LibraryData(
            history: const [],
            stations: const [],
            podcasts: const [],
          )),
      ref.read(collectionsProvider.future).catchError((_) => <Playlist>[]),
      ref.read(downloadsProvider.future).catchError((_) => <DownloadedTrack>[]),
    ]);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final library = ref.watch(libraryProvider);
    final collections = ref.watch(collectionsProvider);
    final favorites = ref.watch(favoritesProvider);
    final downloads = ref.watch(downloadsProvider).valueOrNull ?? const <DownloadedTrack>[];

    return RefreshIndicator(
      color: kSolcoLime,
      backgroundColor: kSolcoNavyCard,
      onRefresh: () => _refresh(ref),
      // Una sliver per sezione: le righe si costruiscono solo quando entrano nello schermo (prima
      // ogni sezione era una Column con TUTTE le sue righe, anche quelle fuori schermo).
      child: CustomScrollView(
        slivers: [
          // I brani scaricati funzionano anche offline: li mostriamo sempre, in cima.
          _DownloadsSection(downloads: downloads),
          ...library.when<List<Widget>>(
            loading: () => const [
              SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.all(48),
                  child: Center(child: CircularProgressIndicator(color: kSolcoLime)),
                ),
              ),
            ],
            error: (err, _) => const [
              SliverToBoxAdapter(
                child: _InlineNotice(
                  text:
                      'La libreria online non è raggiungibile ora. I brani scaricati qui sopra funzionano comunque.',
                ),
              ),
            ],
            data: (data) {
              final allCollections = collections.valueOrNull ?? const <Playlist>[];
              // I Preferiti hanno una sezione propria in cima: escludili dalle playlist normali.
              final playlists = allCollections.where((p) => p.kind != 'favorites').toList();
              final hasFavorites = favorites != null && favorites.items.isNotEmpty;
              if (downloads.isEmpty && data.isEmpty && playlists.isEmpty && !hasFavorites) {
                return const [
                  SliverToBoxAdapter(
                    child: _InlineNotice(
                      text:
                          'La tua libreria è vuota.\nAscolta qualcosa, crea una playlist o scarica un brano.',
                    ),
                  ),
                ];
              }
              return [
                _FavoritesSection(favorites: favorites),
                _HistorySection(history: data.history),
                _PlaylistSection(playlists: playlists),
                _StationsSection(stations: data.stations),
                _PodcastsSection(podcasts: data.podcasts),
              ];
            },
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 24)),
        ],
      ),
    );
  }
}

/// Una sezione della libreria come sliver: l'intestazione, poi [count] righe costruite pigramente.
/// Senza righe la sezione non occupa spazio.
Widget _sectionSliver({
  required Widget header,
  required int count,
  required Widget Function(BuildContext context, int index) row,
}) {
  if (count == 0) return const SliverToBoxAdapter(child: SizedBox.shrink());
  return SliverList.builder(
    itemCount: count + 1,
    itemBuilder: (context, i) => i == 0 ? header : row(context, i - 1),
  );
}

class _DownloadsSection extends ConsumerWidget {
  const _DownloadsSection({required this.downloads});
  final List<DownloadedTrack> downloads;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // La coda di riproduzione si crea al tocco, non a ogni build della libreria.
    return _sectionSliver(
      header: const _SectionHeader('Scaricati'),
      count: downloads.length,
      row: (context, i) {
          final d = downloads[i];
          return ListTile(
            leading: _Art(url: d.displayArtworkUrl, icon: Icons.download_done),
            title: Text(d.title, maxLines: 1, overflow: TextOverflow.ellipsis),
            subtitle: Text(d.artist ?? d.sourceLabel,
                maxLines: 1, overflow: TextOverflow.ellipsis),
            trailing: IconButton(
              icon: const Icon(Icons.delete_outline, color: Colors.white38),
              onPressed: () async {
                final store = await ref.read(offlineStoreProvider.future);
                await store.delete(d.qualifiedId);
                ref.invalidate(downloadsProvider);
              },
            ),
            onTap: () {
              ref.read(playerProvider)?.playItems(downloads.map((t) => t.toPlayable()).toList(), i);
              _openPlayer(context);
            },
          );
      },
    );
  }
}

class _InlineNotice extends StatelessWidget {
  const _InlineNotice({required this.text});
  final String text;
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
      child: Center(
        child: Text(text,
            textAlign: TextAlign.center, style: const TextStyle(color: Colors.white60)),
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.title, {this.trailing});
  final String title;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 20, 8, 4),
      child: Row(
        children: [
          Expanded(
            child: Text(title,
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

class _FavoritesSection extends StatelessWidget {
  const _FavoritesSection({required this.favorites});
  final Playlist? favorites;

  @override
  Widget build(BuildContext context) {
    final fav = favorites;
    if (fav == null || fav.items.isEmpty) return const SliverToBoxAdapter(child: SizedBox.shrink());
    final preview = fav.items.take(4).toList();

    return _sectionSliver(
      count: preview.length,
      header: _SectionHeader(
          'Preferiti',
          trailing: TextButton(
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(
              builder: (_) => const FavoritesScreen(),
            )),
            child: const Text('Vedi tutti'),
          ),
        ),
      row: (context, i) {
          final item = preview[i];
          final removed = item.isRemovedSource;
          return ListTile(
            leading: ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: SizedBox(
                width: 48,
                height: 48,
                child: item.artworkUrl != null
                    ? CachedNetworkImage(imageUrl: item.artworkUrl!, memCacheWidth: coverCachePx(context, 48), fit: BoxFit.cover)
                    : const ColoredBox(
                        color: kSolcoNavyCard, child: Icon(Icons.favorite, color: kSolcoLime)),
              ),
            ),
            title: Text(item.title ?? 'Senza titolo',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: removed ? const TextStyle(color: Colors.white38) : null),
            subtitle: Text(removed ? 'Non più disponibile' : (item.creatorName ?? ''),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: removed ? Colors.white38 : Colors.white54)),
            trailing: Icon(removed ? Icons.block : Icons.lock_outline,
                color: Colors.white24, size: 20),
            onTap: () => ScaffoldMessenger.of(context).showSnackBar(SnackBar(
              content:
                  Text(removed ? kRemovedSourceMessage : 'Questo brano si ascolta dal sito.'),
            )),
          );
      },
    );
  }
}

class _HistorySection extends ConsumerWidget {
  const _HistorySection({required this.history});
  final List<HistoryEntry> history;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (history.isEmpty) return const SliverToBoxAdapter(child: SizedBox.shrink());
    // Una sola conversione per voce (prima: tre). La coda è l'INTERA cronologia riproducibile;
    // [startOf] dà la posizione in coda della prima voce con quell'id.
    final items = <PlayableItem>[];
    final startOf = <String, int>{};
    for (final e in history) {
      final p = e.toPlayable();
      if (p == null) continue;
      startOf.putIfAbsent(e.qualifiedId, () => items.length);
      items.add(p);
    }
    final shown = history.length > 30 ? history.sublist(0, 30) : history;

    return _sectionSliver(
      count: shown.length,
      header: _SectionHeader(
          'Cronologia',
          trailing: TextButton(
            onPressed: () => _confirmClear(context, ref),
            child: const Text('Svuota', style: TextStyle(color: Colors.white54)),
          ),
        ),
      row: (context, i) {
          final entry = shown[i];
          final removed = entry.isRemovedSource;
          final canPlay = startOf.containsKey(entry.qualifiedId);
          return ListTile(
            leading: _Art(url: entry.artworkUrl),
            title: Text(entry.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: removed ? const TextStyle(color: Colors.white38) : null),
            subtitle: Text(
              removed
                  ? '${entry.artistName} · Non più disponibile'
                  : entry.playCount > 1
                      ? '${entry.artistName} · ${entry.playCount} ascolti'
                      : entry.artistName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: removed ? const TextStyle(color: Colors.white38) : null,
            ),
            trailing: Icon(
                canPlay
                    ? Icons.play_arrow
                    : removed
                        ? Icons.block
                        : Icons.open_in_new,
                color: canPlay ? Colors.white70 : Colors.white24),
            onTap: () {
              if (!canPlay) {
                ScaffoldMessenger.of(context).showSnackBar(SnackBar(
                  content: Text(
                      removed ? kRemovedSourceMessage : 'Questa fonte si ascolta dal sito.'),
                ));
                return;
              }
              ref.read(playerProvider)?.playItems(items, startOf[entry.qualifiedId] ?? 0);
              _openPlayer(context);
            },
          );
      },
    );
  }

  Future<void> _confirmClear(BuildContext context, WidgetRef ref) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: kSolcoNavyCard,
        title: const Text('Svuotare la cronologia?'),
        content: const Text('Questa azione non si può annullare.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annulla')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Svuota')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      final api = await ref.read(apiProvider.future);
      await api.clearHistory();
      ref.invalidate(libraryProvider);
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('Operazione non riuscita.')));
      }
    }
  }
}

class _PlaylistSection extends StatelessWidget {
  const _PlaylistSection({required this.playlists});
  final List<Playlist> playlists;
  @override
  Widget build(BuildContext context) {
    return _sectionSliver(
      header: const _SectionHeader('Playlist'),
      count: playlists.length,
      row: (context, i) {
        final p = playlists[i];
        return ListTile(
              leading: const _Art(url: null, icon: Icons.queue_music),
              title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
              subtitle: Text('${p.items.length} brani'),
              trailing: const Icon(Icons.chevron_right, color: Colors.white38),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => PlaylistScreen(playlist: p)),
              ),
            );
      },
    );
  }
}

class _StationsSection extends ConsumerWidget {
  const _StationsSection({required this.stations});
  final List<SavedStation> stations;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return _sectionSliver(
      header: const _SectionHeader('Radio salvate'),
      count: stations.length,
      row: (context, i) {
        final s = stations[i];
        return ListTile(
              leading: _Art(url: s.artworkUrl, icon: Icons.radio),
              title: Text(s.name, maxLines: 1, overflow: TextOverflow.ellipsis),
              subtitle: s.country != null ? Text(s.country!) : null,
              onTap: () {
                ref.read(playerProvider)?.playItems([s.toPlayable()], 0);
                _openPlayer(context);
              },
              trailing: IconButton(
                icon: const Icon(Icons.delete_outline, color: Colors.white38),
                onPressed: () async {
                  final api = await ref.read(apiProvider.future);
                  try {
                    await api.unsaveStation(s.stationId);
                    ref.invalidate(libraryProvider);
                  } catch (_) {}
                },
              ),
            );
      },
    );
  }
}

class _PodcastsSection extends ConsumerWidget {
  const _PodcastsSection({required this.podcasts});
  final List<FollowedPodcast> podcasts;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return _sectionSliver(
      header: const _SectionHeader('Podcast seguiti'),
      count: podcasts.length,
      row: (context, i) {
        final p = podcasts[i];
        return ListTile(
              leading: _Art(url: p.artworkUrl, icon: Icons.podcasts),
              title: Text(p.title, maxLines: 1, overflow: TextOverflow.ellipsis),
              subtitle: p.author != null ? Text(p.author!) : null,
              onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
                builder: (_) => PodcastDetailScreen(
                  podcastId: p.podcastId,
                  fallback: Podcast(
                      id: p.podcastId, title: p.title, author: p.author, artworkUrl: p.artworkUrl),
                ),
              )),
              trailing: IconButton(
                icon: const Icon(Icons.delete_outline, color: Colors.white38),
                onPressed: () async {
                  final api = await ref.read(apiProvider.future);
                  try {
                    await api.unfollowPodcast(p.podcastId);
                    ref.invalidate(libraryProvider);
                  } catch (_) {}
                },
              ),
            );
      },
    );
  }
}

class _Art extends StatelessWidget {
  const _Art({required this.url, this.icon = Icons.music_note});
  final String? url;
  final IconData icon;
  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: SizedBox(
        width: 48,
        height: 48,
        child: url != null
            ? CachedNetworkImage(
                imageUrl: url!, memCacheWidth: coverCachePx(context, 48),
                fit: BoxFit.cover,
                placeholder: (_, __) => const ColoredBox(color: kSolcoNavyCard),
                errorWidget: (_, __, ___) => _fallback(),
              )
            : _fallback(),
      ),
    );
  }

  Widget _fallback() => ColoredBox(color: kSolcoNavyCard, child: Icon(icon, color: kSolcoLime));
}

void _openPlayer(BuildContext context) {
  Navigator.of(context).push(MaterialPageRoute<void>(
    fullscreenDialog: true,
    builder: (_) => const PlayerScreen(),
  ));
}
