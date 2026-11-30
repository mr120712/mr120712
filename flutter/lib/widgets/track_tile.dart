import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import 'cover_cache.dart';

/// Riga di un brano riproducibile: copertina, titolo, artista e stato di riproduzione.
/// [artworkHeaders] porta i cookie di sessione per le copertine servite dal proxy di Solco.
class TrackTile extends StatelessWidget {
  const TrackTile({
    super.key,
    required this.title,
    required this.subtitle,
    this.artworkUrl,
    this.artworkHeaders,
    required this.onTap,
    this.playing = false,
  });

  final String title;
  final String subtitle;
  final String? artworkUrl;
  final Map<String, String>? artworkHeaders;
  final VoidCallback onTap;
  final bool playing;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      onTap: onTap,
      leading: ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: SizedBox(
          width: 48,
          height: 48,
          child: artworkUrl != null
              ? CachedNetworkImage(
                  imageUrl: artworkUrl!, memCacheWidth: coverCachePx(context, 48),
                  httpHeaders: artworkHeaders,
                  fit: BoxFit.cover,
                  placeholder: (_, __) => const ColoredBox(color: kSolcoNavyCard),
                  errorWidget: (_, __, ___) => const _ArtFallback(),
                )
              : const _ArtFallback(),
        ),
      ),
      title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis),
      trailing: Icon(
        playing ? Icons.equalizer : Icons.play_arrow,
        color: playing ? kSolcoLime : Colors.white70,
      ),
    );
  }
}

class _ArtFallback extends StatelessWidget {
  const _ArtFallback();
  @override
  Widget build(BuildContext context) =>
      const ColoredBox(color: kSolcoNavyCard, child: Icon(Icons.music_note, color: kSolcoLime));
}
