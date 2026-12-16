import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The user's own Gemini/OpenAI key, kept on-device only. HyPen never
/// ships, syncs, or falls back to a key of its own — if nothing is
/// stored here, AI features simply stay off.
class ApiKeyStore {
  static const _storage = FlutterSecureStorage();
  static const _geminiKey = 'gemini_api_key';
  static const _openAiKey = 'openai_api_key';

  static Future<void> setGemini(String key) =>
      _storage.write(key: _geminiKey, value: key);
  static Future<String?> getGemini() => _storage.read(key: _geminiKey);

  static Future<void> setOpenAi(String key) =>
      _storage.write(key: _openAiKey, value: key);
  static Future<String?> getOpenAi() => _storage.read(key: _openAiKey);

  static Future<void> clearAll() async {
    await _storage.delete(key: _geminiKey);
    await _storage.delete(key: _openAiKey);
  }

  /// Which provider to use right now, preferring Gemini if both are set.
  static Future<(String provider, String key)?> activeKey() async {
    final gemini = await getGemini();
    if (gemini != null && gemini.isNotEmpty) return ('gemini', gemini);
    final openai = await getOpenAi();
    if (openai != null && openai.isNotEmpty) return ('openai', openai);
    return null;
  }
}
