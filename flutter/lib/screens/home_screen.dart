import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/featured_sections.dart';
import '../widgets/track_tile.dart';
import 'classics_screen.dart';
import 'favorites_screen.dart';
import 'podcasts_screen.dart';
import 'radio_screen.dart';
import 'record_pool_screen.dart';
import 'youtube_screen.dart';

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final trending = ref.watch(trendingProvider);
    final player = ref.watch(playerProvider);
    final tracks = trending.valueOrNull ?? const [];
    return RefreshIndicator(
      onRefresh: () async => ref.refresh(trendingProvider.future),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(top: 8, bottom: 16),
        itemCount: tracks.isEmpty ? 2 : tracks.length + 1,
        itemBuilder: (context, i) {
          if (i == 0) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: _ListeningHero(),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.radio,
                          label: 'Radio',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const RadioScreen()),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.podcasts,
                          label: 'Podcast',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const PodcastsScreen()),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.ondemand_video,
                          label: 'YouTube',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const YouTubeScreen()),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.album,
                          label: 'Record Pool',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const RecordPoolScreen()),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.history_edu,
                          label: 'Classici',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const ClassicsScreen()),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _BrowseCard(
                          icon: Icons.favorite,
                          label: 'Preferiti',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const FavoritesScreen()),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const FeaturedSections(),
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: Text('Tendenze su Audius',
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                ),
              ],
            );
          }
          if (tracks.isEmpty) {
            return Padding(
              padding: const EdgeInsets.all(16),
              child: trending.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (_, __) => _ErrorState(
                  message: 'Impossibile caricare le tendenze.',
                  onRetry: () => ref.invalidate(trendingProvider),
                ),
                data: (_) => const Center(
                  child: Text('Nessun brano in tendenza al momento.'),
                ),
              ),
            );
          }
          final track = tracks[i - 1];
          // Le righe visibili seguono il brano corrente senza ascoltare la posizione del player.
          return ListenableBuilder(
            listenable: player ?? Listenable.merge(const []),
            builder: (context, _) => TrackTile(
              track: track,
              playing: player?.current?.qualifiedId == track.qualifiedId,
              onTap: () => player?.playQueue(tracks, i - 1),
            ),
          );
        },
      ),
    );
  }
}

class _ListeningHero extends StatelessWidget {
  const _ListeningHero();

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Stack(
        children: [
          Positioned.fill(
            child: Image.asset(
              'assets/brand/solco-vinyl.webp',
              fit: BoxFit.cover,
              alignment: Alignment.centerRight,
              excludeFromSemantics: true,
              errorBuilder: (_, __, ___) => const ColoredBox(color: kSolcoNavyCard),
            ),
          ),
          const Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.bottomLeft,
                  end: Alignment.topRight,
                  colors: [Color(0xF0161310), Color(0xA3161310)],
                ),
              ),
            ),
          ),
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 180, minWidth: double.infinity),
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.end,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: const Text(
                      'Segui il suono.',
                      style: TextStyle(
                        fontSize: 36,
                        height: 1.05,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text('Musica, radio dal vivo e podcast.'),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _BrowseCard extends StatelessWidget {
  const _BrowseCard({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    return Material(
      color: kSolcoNavyCard,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Column(
            children: [
              Icon(icon, color: kSolcoLime, size: 28),
              const SizedBox(height: 6),
              Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
            ],
          ),
        ),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  const _ErrorState({required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(message),
          const SizedBox(height: 12),
          OutlinedButton(onPressed: onRetry, child: const Text('Riprova')),
        ],
      ),
    );
  }
}
