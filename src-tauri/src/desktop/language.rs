use super::{lock_unpoisoned, Desktop};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::OnceLock};

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
pub enum Language {
    #[serde(rename = "en")]
    English,
    #[serde(rename = "zh-TW")]
    Traditional,
    #[default]
    #[serde(rename = "zh-CN", other)]
    Simplified,
}

type Messages = HashMap<String, String>;

impl Language {
    pub fn text(self, source: &str) -> &str {
        self.messages()
            .and_then(|messages| messages.get(source))
            .map(String::as_str)
            .unwrap_or(source)
    }

    fn messages(self) -> Option<&'static Messages> {
        static EN: OnceLock<Messages> = OnceLock::new();
        static TW: OnceLock<Messages> = OnceLock::new();
        let (cache, json) = match self {
            Self::Simplified => return None,
            Self::English => (&EN, include_str!("../../../src/locales/en.json")),
            Self::Traditional => (&TW, include_str!("../../../src/locales/zh-TW.json")),
        };
        Some(cache.get_or_init(|| serde_json::from_str(json).expect("invalid UI translation file")))
    }
}

impl Desktop {
    pub fn language(&self) -> Language {
        lock_unpoisoned(&self.file).saved.preferences.language
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translations_share_keys_and_name_placeholders() {
        let en = Language::English.messages().unwrap();
        let tw = Language::Traditional.messages().unwrap();
        assert_eq!(en.len(), tw.len());
        for (key, english) in en {
            for translated in [english, &tw[key]] {
                assert!(!translated.trim().is_empty(), "empty translation for {key}");
                assert_eq!(
                    key.matches("{name}").count(),
                    translated.matches("{name}").count(),
                    "{key}"
                );
            }
        }
    }

    #[test]
    fn menu_language_and_fallback() {
        for (code, language, label) in [
            ("zh-CN", Language::Simplified, "开启鼠标穿透"),
            ("en", Language::English, "Enable click-through"),
            ("zh-TW", Language::Traditional, "開啟滑鼠穿透"),
        ] {
            assert_eq!(serde_json::to_value(language).unwrap(), code);
            assert_eq!(language.text("开启鼠标穿透"), label);
            assert_eq!(language.text("YIERBUBU"), "YIERBUBU");
        }
        assert_eq!(
            serde_json::from_str::<Language>(r#""unknown""#).unwrap(),
            Language::Simplified
        );
    }
}
