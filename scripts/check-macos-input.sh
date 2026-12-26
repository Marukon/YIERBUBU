#!/bin/bash
# Exercise AppKit's real notification and retry path without installing a
# CGEventTap, changing permissions or putting the machine to sleep.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/yierbubu-input.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cat > "$work/check.m" <<'OBJC'
#import <AppKit/AppKit.h>
#include <stdbool.h>
#include <assert.h>

@interface SettingsApp : NSObject
@end
@implementation SettingsApp
- (NSString *)bundleIdentifier { return @"com.apple.systempreferences"; }
@end

@interface PetWindowStub : NSObject
@property NSRect frame;
@property BOOL ignoresMouseEvents;
@property NSWindowOcclusionState occlusionState;
@property NSWindowCollectionBehavior collectionBehavior;
@end
@implementation PetWindowStub
/** 模拟 AppKit 的窗口坐标转换。 */
- (NSPoint)convertPointToScreen:(NSPoint)p {
    return NSMakePoint(self.frame.origin.x + p.x, self.frame.origin.y + p.y);
}
/** 记录拖动结果。 */
- (void)setFrameOrigin:(NSPoint)p { self.frame = NSMakeRect(p.x, p.y, 300, 200); }
@end

/** 构造局部事件，不向系统发送鼠标输入。 */
@interface PetEventStub : NSObject
@property NSEventType type;
@property NSPoint locationInWindow;
@property NSWindow *window;
@property NSEventModifierFlags modifierFlags;
@end
@implementation PetEventStub
@end

/** 保存回调坐标供断言。 */
static NSPoint anchor;
/** 捕获原生菜单请求。 */
void pet_context_menu(double x, double y) { anchor = NSMakePoint(x, y); }

/** 验证坐标翻转、画布确认和松键后的迟到请求。 */
static void checkPointer(PetWindowStub *pet) {
    pet.frame = NSMakeRect(100, 100, 300, 200);
    PetEventStub *input = [PetEventStub new];
    input.window = (NSWindow *)pet;
    input.locationInWindow = NSMakePoint(20, 30);
    NSEvent *event = (NSEvent *)input;
    input.type = NSEventTypeRightMouseDown;
    pet.ignoresMouseEvents = YES;
    assert(handlePetInput(input.window, event) == event);
    pet.ignoresMouseEvents = NO;
    assert(!handlePetInput(input.window, event));
    assert(NSEqualPoints(anchor, NSMakePoint(20, 170)));
    input.type = NSEventTypeLeftMouseDown;
    handlePetInput(input.window, event);
    input.type = NSEventTypeLeftMouseDragged;
    input.locationInWindow = NSMakePoint(80, 20);
    handlePetInput(input.window, event);
    assert(pet.frame.origin.x == 100);
    begin_pet_drag();
    handlePetInput(input.window, event);
    assert(NSEqualPoints(pet.frame.origin, NSMakePoint(160, 90)));
    input.type = NSEventTypeLeftMouseUp;
    handlePetInput(input.window, event);
    begin_pet_drag();
    assert(!petDragging);
}

static unsigned exposures;
static bool exposed;
void pet_exposure_changed(bool visible) {
    assert(NSThread.isMainThread);
    ++exposures;
    exposed = visible;
}

extern bool install_pet_dock_menu(void);
static unsigned wakes, retries;
static bool active = true;
void pet_session_active(bool next) {
    assert(NSThread.isMainThread);
    active = next;
}
static bool unavailable;
static unsigned displayChanges;
void pet_screens_changed(void) {
    assert(NSThread.isMainThread);
    ++displayChanges;
}
extern bool pet_low_power_mode(void);
static unsigned powerChanges;
void pet_power_changed(bool enabled) {
    assert(NSThread.isMainThread && enabled == pet_low_power_mode());
    ++powerChanges;
}

bool pet_resume_input(bool afterWake) {
    assert(NSThread.isMainThread);
    if (afterWake) ++wakes;
    else ++retries;
    return unavailable;
}

void pet_dock_settings(void) {}
void pet_dock_show(void) {}
void pet_dock_reset(void) {}
void pet_dock_disable_pass_through(void) {}

static void drain(double seconds) {
    [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:seconds]];
}

int main(void) {
    @autoreleasepool {
        install_pet_dock_menu();
        PetWindowStub *pet = [PetWindowStub new];
        checkPointer(pet);
        // The pet and popup follow every Space. Only settings moves on demand.
        pet.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces;
        set_pet_overlay((NSWindow *)pet, true, false);
        assert(pet.collectionBehavior & NSWindowCollectionBehaviorCanJoinAllSpaces);
        assert(!(pet.collectionBehavior & NSWindowCollectionBehaviorMoveToActiveSpace));
        PetWindowStub *settings = [PetWindowStub new];
        settings.collectionBehavior = NSWindowCollectionBehaviorParticipatesInCycle;
        set_pet_overlay((NSWindow *)settings, true, true);
        assert(settings.collectionBehavior & NSWindowCollectionBehaviorFullScreenAuxiliary);
        assert(settings.collectionBehavior & NSWindowCollectionBehaviorMoveToActiveSpace);
        assert(!(settings.collectionBehavior & NSWindowCollectionBehaviorCanJoinAllSpaces));
        set_pet_overlay((NSWindow *)settings, false, true);
        assert(settings.collectionBehavior ==
            (NSWindowCollectionBehaviorParticipatesInCycle | NSWindowCollectionBehaviorMoveToActiveSpace));

        observe_pet_exposure((NSWindow *)pet);
        NSNotificationCenter *app = NSNotificationCenter.defaultCenter;
        [app postNotificationName:NSWindowDidChangeOcclusionStateNotification object:PetWindowStub.new];
        assert(exposures == 0);
        pet.occlusionState = NSWindowOcclusionStateVisible;
        [app postNotificationName:NSWindowDidChangeOcclusionStateNotification object:pet];
        assert(exposures == 1 && exposed);
        pet.occlusionState = 0;
        [app postNotificationName:NSWindowDidChangeOcclusionStateNotification object:pet];
        assert(exposures == 2 && !exposed);

        if (@available(macOS 12.0, *)) {
            assert(pet_low_power_mode() == NSProcessInfo.processInfo.lowPowerModeEnabled);
            [NSNotificationCenter.defaultCenter postNotificationName:NSProcessInfoPowerStateDidChangeNotification
                                                              object:NSProcessInfo.processInfo];
            assert(powerChanges == 1);
        }
        for (int i = 0; i < 3; ++i) {
            [NSNotificationCenter.defaultCenter postNotificationName:NSApplicationDidChangeScreenParametersNotification
                                                              object:nil];
        }
        drain(0.05);
        assert(displayChanges == 1);
        NSNotificationCenter *center = NSWorkspace.sharedWorkspace.notificationCenter;
        [center postNotificationName:NSWorkspaceSessionDidResignActiveNotification object:nil];
        assert(!active);
        [center postNotificationName:NSWorkspaceDidWakeNotification object:nil];
        assert(!active);
        [center postNotificationName:NSWorkspaceSessionDidBecomeActiveNotification object:nil];
        assert(active && wakes == 2);
        drain(0.75);
        assert(retries == 0);

        // Failure can persist. A burst schedules one retry, never a polling loop.
        unavailable = true;
        [center postNotificationName:NSWorkspaceDidWakeNotification object:nil];
        [center postNotificationName:NSWorkspaceSessionDidBecomeActiveNotification object:nil];
        assert(wakes == 4 && retries == 0);
        drain(1.25);
        assert(retries == 1);

        [center postNotificationName:NSWorkspaceDidWakeNotification object:nil];
        unavailable = false;
        drain(0.75);
        assert(wakes == 5 && retries == 2);
        [center postNotificationName:NSWorkspaceScreensDidWakeNotification object:nil];
        assert(wakes == 6 && retries == 2);
        [NSNotificationCenter.defaultCenter postNotificationName:NSApplicationDidBecomeActiveNotification object:nil];
        assert(wakes == 6 && retries == 3);
        [center postNotificationName:NSWorkspaceDidDeactivateApplicationNotification object:nil];
        assert(retries == 3);
        [center postNotificationName:NSWorkspaceDidDeactivateApplicationNotification object:nil
                            userInfo:@{NSWorkspaceApplicationKey: (id)SettingsApp.new}];
        assert(wakes == 6 && retries == 4);
        // An isolated center never sends a synthetic unlock to other apps.
        NSNotificationCenter *local = [NSNotificationCenter new];
        observePetUnlock(local);
        [local postNotificationName:@"com.apple.screenIsUnlocked" object:nil];
        assert(active && wakes == 7 && retries == 4);
        puts("PASS macOS pet exposure, wake, unlock, session, app activation, privacy settings and bounded retry");
    }
}
OBJC
clang -fobjc-arc -Wall -Wextra -Werror -framework AppKit \
  -include src-tauri/src/dock_menu.m "$work/check.m" -o "$work/check"
"$work/check"
