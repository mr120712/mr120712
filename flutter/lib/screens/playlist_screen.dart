import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../theme.dart';
import '../widgets/mini_player.dart';
import '../widgets/cover_cache.dart';

/// Dettaglio di una playlist: l'elenco dei brani. I brani YouTube e quelli importati si
/// ascoltano dal sito; quelli di una fonte rimossa restano elencati ma non sono più disponibili.
class PlaylistScreen extends StatelessWidget {
  const PlaylistScreen({super.key, required this.playlist});
  final Playlist playlist;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(playlist.name)),
      bottomNavigationBar: const MiniPlayer(),
      body: playlist.items.isEmpty
          ? const Center(child: Text('Playlist vuota.', style: TextStyle(color: Colors.white60)))
          : ListView.builder(
              itemCount: playlist.items.length,
              itemBuilder: (context, i) {
                final item = playlist.items[i];
                final removed = item.isRemovedSource;
                return ListTile(
                  leading: _ItemArt(url: item.artworkUrl),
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
                  trailing: Icon(removed ? Icons.block : Icons.lock_outline,
                      color: Colors.white24, size: 20),
                  onTap: () => ScaffoldMessenger.of(context).showSnackBar(SnackBar(
                    content: Text(
                        removed ? kRemovedSourceMessage : 'Questo brano si ascolta dal sito.'),
                  )),
                );
              },
            ),
    );
  }

  String _sourceLabel(String source) => switch (source) {
        'youtube' => 'YouTube',
        'song' => 'da cercare',
        _ => 'Non più disponibile',
      };
}

class _ItemArt extends StatelessWidget {
  const _ItemArt({required this.url});
  final String? url;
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

  Widget _fallback() =>
      const ColoredBox(color: kSolcoNavyCard, child: Icon(Icons.music_note, color: kSolcoLime));
}
