import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/cover_cache.dart';
import '../widgets/track_tile.dart';
import 'podcast_detail_screen.dart';

/// Ricerca unificata: brani in evidenza di Solco, radio e podcast in un colpo solo.
class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});
  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  final _controller = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    // Mentre si scrive NON si interroga YouTube (costa quota): ha la sua schermata.
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      ref.read(searchQueryProvider.notifier).state = value;
    });
  }

  @override
  Widget build(BuildContext context) {
    final results = ref.watch(searchResultsProvider);
    final query = ref.watch(searchQueryProvider);
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            controller: _controller,
            onChanged: _onChanged,
            textInputAction: TextInputAction.search,
            decoration: const InputDecoration(
              hintText: 'Cerca brani, radio, podcast…',
              prefixIcon: Icon(Icons.search),
            ),
          ),
        ),
        Expanded(
          child: results.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (e, _) => const Center(child: Text('Ricerca non riuscita. Riprova.')),
            data: (found) {
              if (query.trim().length < 2) {
                return const Center(child: Text('Scrivi almeno due lettere per cercare.'));
              }
              if (found.isEmpty) {
                return const Center(child: Text('Nessun risultato.'));
              }
              return _Results(found: found);
            },
          ),
        ),
      ],
    );
  }
}

/// I risultati divisi per fonte: brani in evidenza, radio, podcast (solo le sezioni non vuote).
class _Results extends ConsumerWidget {
  const _Results({required this.found});
  final SearchResults found;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ref.watch(apiProvider).valueOrNull;
    final player = ref.watch(playerProvider);
    final cookie = ref.watch(featuredCookieProvider).valueOrNull ?? const <String, String>{};
    final featured = found.featured;
    final stations = found.stations;
    final podcasts = found.podcasts;

    // Le righe seguono il brano corrente senza ascoltare la posizione del player.
    return ListenableBuilder(
      listenable: player ?? Listenable.merge(const []),
      builder: (context, _) {
        final currentId = player?.current?.qualifiedId;
        return ListView(
          children: [
            if (featured.isNotEmpty) const _SectionTitle('In evidenza'),
            for (var i = 0; i < featured.length; i++)
              TrackTile(
                title: featured[i].title,
                subtitle: (featured[i].artist == null || featured[i].artist!.isEmpty)
                    ? 'In evidenza'
                    : featured[i].artist!,
                artworkUrl: (api == null || featured[i].artworkUrl == null)
                    ? null
                    : api.featuredUrl(featured[i].artworkUrl!),
                artworkHeaders: cookie.isEmpty ? null : cookie,
                playing: currentId == 'featured:${featured[i].id}',
                onTap: () => player?.playItems(
                  featured.map((t) => t.toPlayable()).toList(),
                  i,
                ),
              ),
            if (stations.isNotEmpty) const _SectionTitle('Radio'),
            for (var i = 0; i < stations.length; i++)
              ListTile(
                leading: _Art(url: stations[i].artworkUrl, icon: Icons.radio),
                title: Text(stations[i].name, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text(
                  [stations[i].country, if (stations[i].tags.isNotEmpty) stations[i].tags.first]
                      .whereType<String>()
                      .join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: Icon(
                  currentId == 'radio:${stations[i].id}' ? Icons.equalizer : Icons.play_arrow,
                  color: currentId == 'radio:${stations[i].id}' ? kSolcoLime : Colors.white70,
                ),
                onTap: () => player?.playItems(
                  stations.map((s) => s.toPlayable()).toList(),
                  i,
                ),
              ),
            if (podcasts.isNotEmpty) const _SectionTitle('Podcast'),
            for (final podcast in podcasts)
              ListTile(
                leading: _Art(url: podcast.artworkUrl, icon: Icons.podcasts),
                title: Text(podcast.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: podcast.author != null
                    ? Text(podcast.author!, maxLines: 1, overflow: TextOverflow.ellipsis)
                    : null,
                trailing: const Icon(Icons.chevron_right, color: Colors.white38),
                onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
                  builder: (_) => PodcastDetailScreen(podcastId: podcast.id, fallback: podcast),
                )),
              ),
          ],
        );
      },
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.title);
  final String title;
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
    );
  }
}

class _Art extends StatelessWidget {
  const _Art({required this.url, required this.icon});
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
