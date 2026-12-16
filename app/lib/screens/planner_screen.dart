import 'dart:async';
import 'package:flutter/material.dart';
import 'package:rust_lib_hypen/api.dart' as bridge;

/// Free-form outline / character sheets / plot-thread notes, stored
/// alongside the chapters in the same project file. Kept intentionally
/// unstructured for v1 — structure (per-character sheets, a thread
/// tracker) is a good "Everything else" follow-up, not a Feature-tier one.
class PlannerScreen extends StatefulWidget {
  final bridge.Project project;
  const PlannerScreen({super.key, required this.project});

  @override
  State<PlannerScreen> createState() => _PlannerScreenState();
}

class _PlannerScreenState extends State<PlannerScreen> {
  final _controller = TextEditingController();
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    bridge.plannerNotes(project: widget.project).then((v) => _controller.text = v);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), () {
      bridge.setPlannerNotes(project: widget.project, notes: text);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Project Planner')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: TextField(
          controller: _controller,
          onChanged: _onChanged,
          maxLines: null,
          expands: true,
          textAlignVertical: TextAlignVertical.top,
          decoration: const InputDecoration(
            border: InputBorder.none,
            hintText: 'Outline, character sheets, plot threads…',
          ),
        ),
      ),
    );
  }
}
