import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:rust_lib_hypen/api.dart' as bridge;

/// Structured as three sections (Outline / Characters / Plot Threads)
/// rather than one blank box -- stored as a small JSON object inside
/// the same `planner_notes` string field, so hypen-core's file format
/// doesn't need to change for this. A deeper structure (per-character
/// sheets, a visual thread tracker) is a fine "Everything else" follow-up,
/// not a Feature-tier one.
class PlannerScreen extends StatefulWidget {
  final bridge.Project project;
  const PlannerScreen({super.key, required this.project});

  @override
  State<PlannerScreen> createState() => _PlannerScreenState();
}

class _PlannerScreenState extends State<PlannerScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 3, vsync: this);
  final _outline = TextEditingController();
  final _characters = TextEditingController();
  final _threads = TextEditingController();
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    bridge.plannerNotes(project: widget.project).then((raw) {
      final sections = _decode(raw);
      _outline.text = sections['outline'] ?? '';
      _characters.text = sections['characters'] ?? '';
      _threads.text = sections['threads'] ?? '';
    });
    for (final c in [_outline, _characters, _threads]) {
      c.addListener(_onChanged);
    }
  }

  Map<String, String> _decode(String raw) {
    if (raw.isEmpty) return {};
    try {
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      return decoded.map((k, v) => MapEntry(k, v as String));
    } catch (_) {
      // Pre-existing plain-text notes from before this screen was
      // structured -- keep them, just put them under Outline.
      return {'outline': raw};
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _tabs.dispose();
    _outline.dispose();
    _characters.dispose();
    _threads.dispose();
    super.dispose();
  }

  void _onChanged() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), () {
      final encoded = jsonEncode({
        'outline': _outline.text,
        'characters': _characters.text,
        'threads': _threads.text,
      });
      bridge.setPlannerNotes(project: widget.project, notes: encoded);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Project Planner'),
        bottom: TabBar(
          controller: _tabs,
          tabs: const [
            Tab(text: 'Outline'),
            Tab(text: 'Characters'),
            Tab(text: 'Plot Threads'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabs,
        children: [
          _notesField(_outline, 'Act/scene breakdown, beats, pacing notes…'),
          _notesField(_characters, 'One per character: name, goal, arc, voice notes…'),
          _notesField(_threads, 'Open questions, setups that need a payoff, continuity to track…'),
        ],
      ),
    );
  }

  Widget _notesField(TextEditingController controller, String hint) {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: TextField(
        controller: controller,
        maxLines: null,
        expands: true,
        textAlignVertical: TextAlignVertical.top,
        decoration: InputDecoration(border: InputBorder.none, hintText: hint),
      ),
    );
  }
}
