import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter/services.dart';
import 'package:rust_lib_hypen/api.dart' as bridge;

/// Royal Road has no upload API, so this screen does the two things
/// that are actually possible: format the chapter as plain text and
/// let the user copy it, then open Royal Road's own chapter editor for
/// them to paste into. No automated login or posting.
class ExportScreen extends StatelessWidget {
  final bridge.Project project;
  const ExportScreen({super.key, required this.project});

  Future<void> _exportDocx(BuildContext context) async {
    final path = await FilePicker.platform.saveFile(
      dialogTitle: 'Save as Word document',
      fileName: 'novel.docx',
    );
    if (path == null) return;
    final result = await bridge.exportDocx(project: project, outPath: path);
    _notify(context, result == null ? 'Saved to $path' : 'Export failed: $result');
  }

  Future<void> _exportPdf(BuildContext context) async {
    final path = await FilePicker.platform.saveFile(
      dialogTitle: 'Save as PDF',
      fileName: 'novel.pdf',
    );
    if (path == null) return;
    final result = await bridge.exportPdf(project: project, outPath: path);
    _notify(context, result == null ? 'Saved to $path' : 'Export failed: $result');
  }

  Future<void> _prepareForRoyalRoad(BuildContext context, int chapterIndex) async {
    final text = await bridge.royalroadPasteText(
      project: project,
      chapterIndex: chapterIndex,
    );
    await Clipboard.setData(ClipboardData(text: text));
    _notify(context, 'Chapter copied — opening Royal Road…');
    await launchUrl(
      Uri.parse('https://www.royalroad.com/author-dashboard/chapters'),
      mode: LaunchMode.externalApplication,
    );
  }

  void _notify(BuildContext context, String message) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Export')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ListTile(
            leading: const Icon(Icons.description_outlined),
            title: const Text('Export as Word (.docx)'),
            onTap: () => _exportDocx(context),
          ),
          ListTile(
            leading: const Icon(Icons.picture_as_pdf_outlined),
            title: const Text('Export as PDF'),
            onTap: () => _exportPdf(context),
          ),
          const Divider(height: 32),
          Text(
            'Royal Road has no upload API — this copies the chapter text '
            'and opens Royal Road\u2019s own editor for you to paste it in.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 8),
          ListTile(
            leading: const Icon(Icons.open_in_new),
            title: const Text('Prepare chapter 1 for Royal Road'),
            onTap: () => _prepareForRoyalRoad(context, 0),
          ),
        ],
      ),
    );
  }
}
