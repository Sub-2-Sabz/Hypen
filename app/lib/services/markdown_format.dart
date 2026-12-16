import 'package:flutter/material.dart';

/// Formatting markup is plain Markdown-style markers (**bold**, *italic*,
/// # Heading, - item) rather than a hidden rich-text format. That keeps
/// the CRDT-synced, autocorrect-checked, AI-checked string as the single
/// source of truth everywhere (editor, p2p sync, docx/pdf export,
/// Royal Road paste) instead of maintaining a parallel rich-text model
/// that each of those would need to understand separately.
class MarkdownFormat {
  /// Wraps the current selection in [marker] (or removes it if the
  /// selection is already wrapped — acts as a toggle). With no
  /// selection, inserts an empty wrapped pair and places the cursor
  /// between them.
  static void toggleInline(TextEditingController controller, String marker) {
    final text = controller.text;
    final sel = controller.selection;
    if (!sel.isValid) return;

    final start = sel.start;
    final end = sel.end;
    final mLen = marker.length;

    final alreadyWrapped = start >= mLen &&
        end + mLen <= text.length &&
        text.substring(start - mLen, start) == marker &&
        text.substring(end, end + mLen) == marker;

    if (alreadyWrapped) {
      final newText = text.substring(0, start - mLen) +
          text.substring(start, end) +
          text.substring(end + mLen);
      controller.value = TextEditingValue(
        text: newText,
        selection: TextSelection(baseOffset: start - mLen, extentOffset: end - mLen),
      );
      return;
    }

    final selected = text.substring(start, end);
    final newText = text.replaceRange(start, end, '$marker$selected$marker');
    controller.value = TextEditingValue(
      text: newText,
      selection: selected.isEmpty
          ? TextSelection.collapsed(offset: start + mLen)
          : TextSelection(baseOffset: start, extentOffset: end + 2 * mLen),
    );
  }

  /// Prefixes every line touched by the selection with [prefix] (toggles
  /// off if already present). Used for headings and bullet lists, which
  /// are line-level rather than inline markers.
  static void toggleLinePrefix(TextEditingController controller, String prefix) {
    final text = controller.text;
    final sel = controller.selection;
    if (!sel.isValid) return;

    final lineStart = text.lastIndexOf('\n', sel.start - 1) + 1;
    var lineEnd = text.indexOf('\n', sel.end);
    if (lineEnd == -1) lineEnd = text.length;

    final block = text.substring(lineStart, lineEnd);
    final lines = block.split('\n');
    final alreadyPrefixed = lines.every((l) => l.startsWith(prefix) || l.isEmpty);

    final newLines = lines
        .map((l) => alreadyPrefixed
            ? (l.startsWith(prefix) ? l.substring(prefix.length) : l)
            : '$prefix$l')
        .join('\n');

    final newText = text.replaceRange(lineStart, lineEnd, newLines);
    final delta = newLines.length - block.length;
    controller.value = TextEditingValue(
      text: newText,
      selection: TextSelection(
        baseOffset: (sel.baseOffset + (alreadyPrefixed ? -prefix.length : prefix.length))
            .clamp(lineStart, newText.length),
        extentOffset: (sel.extentOffset + delta).clamp(lineStart, newText.length),
      ),
    );
  }

  /// Renders the markers as actual styled text for the read-mode
  /// preview. Deliberately simple (bold/italic/headings/bullets only —
  /// matches exactly what the toolbar can produce and what hypen-export
  /// parses) rather than a general Markdown implementation.
  static List<InlineSpan> renderPreview(String source, TextStyle base) {
    final spans = <InlineSpan>[];
    for (final line in source.split('\n')) {
      TextStyle style = base;
      String content = line;
      if (line.startsWith('# ')) {
        style = base.copyWith(fontSize: (base.fontSize ?? 16) * 1.6, fontWeight: FontWeight.bold);
        content = line.substring(2);
      } else if (line.startsWith('- ')) {
        content = '•  ${line.substring(2)}';
      }
      spans.addAll(_renderInline(content, style));
      spans.add(const TextSpan(text: '\n'));
    }
    return spans;
  }

  static List<InlineSpan> _renderInline(String text, TextStyle base) {
    final spans = <InlineSpan>[];
    final pattern = RegExp(r'\*\*(.+?)\*\*|\*(.+?)\*');
    int last = 0;
    for (final match in pattern.allMatches(text)) {
      if (match.start > last) {
        spans.add(TextSpan(text: text.substring(last, match.start), style: base));
      }
      if (match.group(1) != null) {
        spans.add(TextSpan(text: match.group(1), style: base.copyWith(fontWeight: FontWeight.bold)));
      } else if (match.group(2) != null) {
        spans.add(TextSpan(text: match.group(2), style: base.copyWith(fontStyle: FontStyle.italic)));
      }
      last = match.end;
    }
    if (last < text.length) {
      spans.add(TextSpan(text: text.substring(last), style: base));
    }
    return spans;
  }
}
