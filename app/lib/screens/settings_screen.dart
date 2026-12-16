import 'package:flutter/material.dart';
import '../services/api_key_store.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _gemini = TextEditingController();
  final _openAi = TextEditingController();
  bool _saved = false;

  @override
  void initState() {
    super.initState();
    ApiKeyStore.getGemini().then((v) => _gemini.text = v ?? '');
    ApiKeyStore.getOpenAi().then((v) => _openAi.text = v ?? '');
  }

  Future<void> _save() async {
    await ApiKeyStore.setGemini(_gemini.text.trim());
    await ApiKeyStore.setOpenAi(_openAi.text.trim());
    setState(() => _saved = true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('AI Assistant')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            'Bring your own key. It stays on this device (Keychain/Keystore) '
            'and HyPen talks to Google/OpenAI directly with it — nothing '
            'passes through us, and we never ship a key of our own.',
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 24),
          TextField(
            controller: _gemini,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'Gemini API key',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _openAi,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'OpenAI API key',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 24),
          FilledButton(
            onPressed: _save,
            child: const Text('Save'),
          ),
          if (_saved) ...[
            const SizedBox(height: 12),
            const Text('Saved.'),
          ],
        ],
      ),
    );
  }
}
