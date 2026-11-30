import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/models.dart';
import '../api/solco_api.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/mini_player.dart';
import '../widgets/cover_cache.dart';

/// Sezione dedicata ai Preferiti: i brani salvati col cuore, elencati e rimovibili. I brani
/// YouTube e quelli importati si ascoltano dal sito; quelli di una fonte rimossa restano
/// elencati ma non sono più disponibili.
class FavoritesScreen extends ConsumerWidget {
  const FavoritesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final collectionsAsync = ref.watch(collectionsProvider);
    final favorites = ref.watch(favoritesProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Preferiti')),
      bottomNavigationBar: const MiniPlayer(),
      body: collectionsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator(color: kSolcoLime)),
        error: (_, __) => const Center(
          child: Text('Impossibile caricare i Preferiti.',
              style: TextStyle(color: Colors.white60)),
        ),
        data: (_) {
          final fav = favorites;
          if (fav == null || fav.items.isEmpty) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(28),
                child: Text(
                  'Nessun preferito.\nI brani che salvi col cuore sul sito compaiono qui.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white60),
                ),
              ),
            );
          }
          return ListView.builder(
            itemCount: fav.items.length,
            itemBuilder: (context, i) {
              final item = fav.items[i];
              final removed = item.isRemovedSource;
              return ListTile(
                leading: _FavArt(url: item.artworkUrl),
                title: Text(item.title ?? 'Senza titolo',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: removed ? const TextStyle(color: Colors.white38) : null),
                subtitle: Text(
                  [item.creatorName ?? '', _sourceLabel(item.source)]
                      .where((part) => part.isNotEmpty)
                      .join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: Colors.white38),
                ),
                trailing: IconButton(
                  icon: const Icon(Icons.favorite, color: kSolcoLime, size: 20),
                  tooltip: 'Togli dai Preferiti',
                  onPressed: () async {
                    final messenger = ScaffoldMessenger.of(context);
                    try {
                      final api = await ref.read(apiProvider.future);
                      await api.removeCollectionItem(fav.id, item.id);
                      ref.invalidate(collectionsProvider);
                      messenger
                          .showSnackBar(const SnackBar(content: Text('Rimosso dai Preferiti.')));
                    } catch (e) {
                      messenger.showSnackBar(SnackBar(
                        content:
                            Text(e is SolcoApiException ? e.message : 'Operazione non riuscita.'),
                      ));
                    }
                  },
                ),
                onTap: () => ScaffoldMessenger.of(context).showSnackBar(SnackBar(
                  content: Text(
                      removed ? kRemovedSourceMessage : 'Questo brano si ascolta dal sito.'),
                )),
              );
            },
          );
        },
      ),
    );
  }

  String _sourceLabel(String source) => switch (source) {
        'youtube' => 'YouTube',
        'song' => 'Brano importato',
        _ => 'Non più disponibile',
      };
}

class _FavArt extends StatelessWidget {
  const _FavArt({this.url});
  final String? url;
  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(6),
      child: SizedBox(
        width: 48,
        height: 48,
        child: url != null
            ? CachedNetworkImage(imageUrl: url!, memCacheWidth: coverCachePx(context, 48), fit: BoxFit.cover)
            : const ColoredBox(color: kSolcoNavyCard, child: Icon(Icons.music_note, color: kSolcoLime)),
      ),
    );
  }
}
