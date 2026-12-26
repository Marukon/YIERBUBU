#import <Foundation/Foundation.h>
#import <CoreAudio/AudioHardware.h>
#include <Availability.h>
#include <libproc.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

extern bool pet_music_is_player(const char *bundle_id, const char *exec_path);
extern void pet_music_changed(uint32_t generation, bool playing);

#if defined(__MAC_14_2)

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wunguarded-availability-new"

static const AudioObjectPropertyAddress kPetProcessListAddress = {
    kAudioHardwarePropertyProcessObjectList,
    kAudioObjectPropertyScopeGlobal,
    kAudioObjectPropertyElementMain
};

static const AudioObjectPropertyAddress kPetProcessBundleIDAddress = {
    kAudioProcessPropertyBundleID,
    kAudioObjectPropertyScopeGlobal,
    kAudioObjectPropertyElementMain
};

static const AudioObjectPropertyAddress kPetProcessPIDAddress = {
    kAudioProcessPropertyPID,
    kAudioObjectPropertyScopeGlobal,
    kAudioObjectPropertyElementMain
};

static const AudioObjectPropertyAddress kPetProcessRunningOutputAddress = {
    kAudioProcessPropertyIsRunningOutput,
    kAudioObjectPropertyScopeGlobal,
    kAudioObjectPropertyElementMain
};

static dispatch_queue_t petMusicQueue(void) {
    static dispatch_queue_t queue;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        queue = dispatch_queue_create("local.yierbubu.music", DISPATCH_QUEUE_SERIAL);
    });
    return queue;
}

static atomic_bool sStartedOnce = ATOMIC_VAR_INIT(false);

// All mutable state below is accessed exclusively on `petMusicQueue()`.
static bool sActive = false;
static uint32_t sGeneration = 0;
static int sLastPlaying = -1;
static AudioObjectPropertyListenerBlock sSystemListener = nil;
static NSMutableDictionary<NSNumber *, AudioObjectPropertyListenerBlock> *sWatchedListeners = nil;
static NSMutableSet<NSNumber *> *sIgnoredObjects = nil;

static void petMusicRemoveProcessListener(NSNumber *key, AudioObjectPropertyListenerBlock block) {
    AudioObjectRemovePropertyListenerBlock(
        (AudioObjectID)key.unsignedIntValue,
        &kPetProcessRunningOutputAddress,
        petMusicQueue(),
        block
    );
}

static bool petProcessIsRunningOutput(AudioObjectID objectID) {
    UInt32 running = 0;
    UInt32 size = (UInt32)sizeof(running);
    OSStatus status = AudioObjectGetPropertyData(
        objectID,
        &kPetProcessRunningOutputAddress,
        0,
        NULL,
        &size,
        &running
    );
    return status == noErr && running != 0;
}

static void petMusicEvaluateLocked(void) {
    if (!sActive) return;
    bool anyPlaying = false;
    for (NSNumber *key in sWatchedListeners) {
        if (petProcessIsRunningOutput((AudioObjectID)key.unsignedIntValue)) {
            anyPlaying = true;
            break;
        }
    }
    int next = anyPlaying ? 1 : 0;
    if (next != sLastPlaying) {
        sLastPlaying = next;
        pet_music_changed(sGeneration, anyPlaying);
    }
}

static bool petInspectProcess(AudioObjectID objectID, pid_t *outPID) {
    pid_t pid = 0;
    UInt32 pidSize = (UInt32)sizeof(pid);
    if (AudioObjectGetPropertyData(objectID, &kPetProcessPIDAddress, 0, NULL, &pidSize, &pid) != noErr) {
        pid = 0;
    }
    *outPID = pid;

    CFStringRef rawBundleID = NULL;
    UInt32 bundleSize = (UInt32)sizeof(rawBundleID);
    OSStatus bundleStatus = AudioObjectGetPropertyData(
        objectID,
        &kPetProcessBundleIDAddress,
        0,
        NULL,
        &bundleSize,
        &rawBundleID
    );
    NSString *bundleID = nil;
    if (bundleStatus == noErr && rawBundleID != NULL) {
        bundleID = (__bridge_transfer NSString *)rawBundleID;
    }

    char pathBuf[PROC_PIDPATHINFO_MAXSIZE];
    pathBuf[0] = '\0';
    if (pid > 0) {
        int len = proc_pidpath(pid, pathBuf, (uint32_t)sizeof(pathBuf));
        if (len <= 0) {
            pathBuf[0] = '\0';
        } else {
            pathBuf[sizeof(pathBuf) - 1] = '\0';
        }
    }

    const char *bundleUTF8 = bundleID ? bundleID.UTF8String : "";
    return pet_music_is_player(bundleUTF8 ? bundleUTF8 : "", pathBuf);
}

static void petMusicSyncProcessesLocked(void) {
    if (!sActive) return;

    UInt32 dataSize = 0;
    OSStatus sizeStatus = AudioObjectGetPropertyDataSize(
        kAudioObjectSystemObject,
        &kPetProcessListAddress,
        0,
        NULL,
        &dataSize
    );

    NSMutableSet<NSNumber *> *currentSet = [NSMutableSet set];
    if (sizeStatus == noErr && dataSize >= sizeof(AudioObjectID)) {
        UInt32 capacity = (dataSize / (UInt32)sizeof(AudioObjectID)) + 8;
        UInt32 bufferBytes = capacity * (UInt32)sizeof(AudioObjectID);
        AudioObjectID *objects = (AudioObjectID *)malloc(bufferBytes);
        if (objects != NULL) {
            OSStatus listStatus = AudioObjectGetPropertyData(
                kAudioObjectSystemObject,
                &kPetProcessListAddress,
                0,
                NULL,
                &bufferBytes,
                objects
            );
            if (listStatus == noErr) {
                UInt32 count = bufferBytes / (UInt32)sizeof(AudioObjectID);
                for (UInt32 i = 0; i < count; ++i) {
                    if (objects[i] != kAudioObjectUnknown) {
                        [currentSet addObject:@(objects[i])];
                    }
                }
            }
            free(objects);
        }
    }

    for (NSNumber *key in [sWatchedListeners allKeys]) {
        if (![currentSet containsObject:key]) {
            petMusicRemoveProcessListener(key, sWatchedListeners[key]);
            [sWatchedListeners removeObjectForKey:key];
        }
    }
    [sIgnoredObjects intersectSet:currentSet];

    uint32_t expectedGen = sGeneration;
    for (NSNumber *key in currentSet) {
        if (sWatchedListeners[key] != nil || [sIgnoredObjects containsObject:key]) {
            continue;
        }
        AudioObjectID objectID = (AudioObjectID)key.unsignedIntValue;
        pid_t pid = 0;
        if (petInspectProcess(objectID, &pid)) {
            AudioObjectPropertyListenerBlock procBlock =
                ^(UInt32 inNumberAddresses, const AudioObjectPropertyAddress *inAddresses) {
                    (void)inNumberAddresses;
                    (void)inAddresses;
                    if (!sActive || sGeneration != expectedGen) return;
                    petMusicEvaluateLocked();
                };
            if (AudioObjectAddPropertyListenerBlock(
                    objectID,
                    &kPetProcessRunningOutputAddress,
                    petMusicQueue(),
                    procBlock) == noErr) {
                sWatchedListeners[key] = procBlock;
            }
        } else if (pid > 0) {
            [sIgnoredObjects addObject:key];
        }
    }

    petMusicEvaluateLocked();
}

static void petMusicStopLocked(void) {
    sActive = false;
    sLastPlaying = -1;
    if (sSystemListener != nil) {
        AudioObjectRemovePropertyListenerBlock(
            kAudioObjectSystemObject,
            &kPetProcessListAddress,
            petMusicQueue(),
            sSystemListener
        );
        sSystemListener = nil;
    }
    for (NSNumber *key in sWatchedListeners) {
        petMusicRemoveProcessListener(key, sWatchedListeners[key]);
    }
    [sWatchedListeners removeAllObjects];
    [sIgnoredObjects removeAllObjects];
}

bool pet_music_supported(void) {
    static bool supported = false;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        if ([NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){14, 2, 0}]) {
            supported = AudioObjectHasProperty(kAudioObjectSystemObject, &kPetProcessListAddress);
        }
    });
    return supported;
}

void pet_music_set(bool enabled, uint32_t generation) {
    if (!pet_music_supported()) return;
    atomic_store(&sStartedOnce, true);
    dispatch_async(petMusicQueue(), ^{
        petMusicStopLocked();
        if (!enabled) return;
        if (sWatchedListeners == nil) {
            sWatchedListeners = [NSMutableDictionary new];
        }
        if (sIgnoredObjects == nil) {
            sIgnoredObjects = [NSMutableSet new];
        }
        sActive = true;
        sGeneration = generation;

        AudioObjectPropertyListenerBlock sysBlock =
            ^(UInt32 inNumberAddresses, const AudioObjectPropertyAddress *inAddresses) {
                (void)inNumberAddresses;
                (void)inAddresses;
                if (!sActive || sGeneration != generation) return;
                petMusicSyncProcessesLocked();
            };
        if (AudioObjectAddPropertyListenerBlock(
                kAudioObjectSystemObject,
                &kPetProcessListAddress,
                petMusicQueue(),
                sysBlock) == noErr) {
            sSystemListener = sysBlock;
        }
        petMusicSyncProcessesLocked();
    });
}

void pet_music_shutdown(void) {
    if (!atomic_load(&sStartedOnce)) return;
    dispatch_sync(petMusicQueue(), ^{
        petMusicStopLocked();
    });
}

#pragma clang diagnostic pop

#else

bool pet_music_supported(void) {
    return false;
}

void pet_music_set(bool enabled, uint32_t generation) {
    (void)enabled;
    (void)generation;
}

void pet_music_shutdown(void) {
}

#endif
