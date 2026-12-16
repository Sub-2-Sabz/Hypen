import 'package:flutter/material.dart';
import 'package:rust_lib_hypen/api.dart' as bridge;
import 'editor_screen.dart';
import 'planner_screen.dart';
import 'export_screen.dart';
import 'settings_screen.dart';

/// Where the app lands: the project's chapter list plus the planner,
/// export, and settings entry points. `_project` is the Rust-side
/// opaque handle (flutter_rust_bridge keeps the real data in Rust;
/// this widget just holds a reference to it).
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late bridge.Project _project;
  List<String> _chapterTitles = [];

  @override
  void initState() {
    super.initState();
    // TODO: on startup, check for a last-opened project file and call
    // bridge.loadProject(path: ...) instead of always starting fresh.
    _project = bridge.newProject(title: 'Untitled Novel');
  }

  Future<void> _addChapter() async {
    final index = _chapterTitles.length;
    await bridge.addChapter(
      project: _project,
      id: 'ch_$index',
      title: 'Chapter ${index + 1}',
    );
    setState(() => _chapterTitles.add('Chapter ${index + 1}'));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('HyPen'),
        actions: [
          IconButton(
            icon: const Icon(Icons.checklist_rtl),
            tooltip: 'Planner',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => PlannerScreen(project: _project)),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.ios_share),
            tooltip: 'Export',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => ExportScreen(project: _project)),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.settings),
            tooltip: 'AI Assistant settings',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const SettingsScreen()),
            ),
          ),
        ],
      ),
      body: _chapterTitles.isEmpty
          ? const Center(child: Text('No chapters yet — tap + to start one.'))
          : ListView.builder(
              itemCount: _chapterTitles.length,
              itemBuilder: (context, i) => ListTile(
                leading: const Icon(Icons.menu_book_outlined),
                title: Text(_chapterTitles[i]),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => EditorScreen(project: _project, chapterIndex: i),
                  ),
                ),
              ),
            ),
      floatingActionButton: FloatingActionButton(
        onPressed: _addChapter,
        child: const Icon(Icons.add),
      ),
    );
  }
}
