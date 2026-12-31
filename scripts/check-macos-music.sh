#!/bin/bash
# Verify that `src-tauri/src/music_macos.m` compiles cleanly under `-Wall -Wextra -Werror`
# and exercises CoreAudio Process Object registration and clean shutdown on macOS.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/yierbubu-music.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

cat > "$work/check.m" <<'OBJC'
#import <Foundation/Foundation.h>
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

extern bool pet_music_supported(void);
extern void pet_music_set(bool enabled, uint32_t generation);
extern void pet_music_shutdown(void);

static unsigned callbacks = 0;
static uint32_t lastGeneration = 0;

bool pet_music_is_player(const char *bundle_id, const char *exec_path) {
    (void)exec_path;
    return bundle_id != NULL && (
        strcmp(bundle_id, "com.apple.Music") == 0 ||
        strcmp(bundle_id, "com.spotify.client") == 0 ||
        strcmp(bundle_id, "com.netease.163music") == 0 ||
        strcmp(bundle_id, "com.tencent.QQMusicMac") == 0
    );
}

void pet_music_changed(uint32_t generation, bool playing) {
    (void)playing;
    lastGeneration = generation;
    ++callbacks;
}

int main(void) {
    @autoreleasepool {
        bool supported = pet_music_supported();
        bool atLeast14_2 = [NSProcessInfo.processInfo
            isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){14, 2, 0}];
        if (!atLeast14_2) {
            assert(!supported);
        }
        pet_music_set(true, 7);
        pet_music_shutdown();
        if (supported) {
            assert(callbacks >= 1 && lastGeneration == 7);
        }
        pet_music_set(false, 8);
        pet_music_shutdown();
        puts("PASS macOS CoreAudio process object music monitor lifecycle");
    }
    return 0;
}
OBJC

clang -fobjc-arc -Wall -Wextra -Werror \
  -framework Foundation -framework CoreAudio -framework CoreFoundation \
  src-tauri/src/music_macos.m "$work/check.m" -o "$work/check"
"$work/check"
