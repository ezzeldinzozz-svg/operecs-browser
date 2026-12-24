// For tests (scripts/test-harness.js, realMouse): hands a window mouse events the way macOS does, without
// touching the pointer. sendInputEvent goes straight to the page and skips what the window makes of a
// press, such as dragging it (-webkit-app-region).
#import <Cocoa/Cocoa.h>
extern "C" {
typedef void* napi_env; typedef void* napi_value; typedef void* napi_callback_info; typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env, napi_callback_info);
napi_status napi_create_function(napi_env, const char*, size_t, napi_callback, void*, napi_value*);
napi_status napi_get_cb_info(napi_env, napi_callback_info, size_t*, napi_value*, napi_value*, void**);
napi_status napi_get_value_double(napi_env, napi_value, double*);
napi_status napi_get_buffer_info(napi_env, napi_value, void**, size_t*);
napi_status napi_create_string_utf8(napi_env, const char*, size_t, napi_value*);
napi_status napi_set_named_property(napi_env, napi_value, const char*, napi_value);
static napi_value Tap(napi_env env, napi_callback_info info) { // (handle, kind 0 down 1 up 2 drag, x, y from the top left)
  size_t n = 4; napi_value a[4]; napi_get_cb_info(env, info, &n, a, nullptr, nullptr);
  void* p; size_t len; napi_get_buffer_info(env, a[0], &p, &len);
  double kind, x, y; napi_get_value_double(env, a[1], &kind); napi_get_value_double(env, a[2], &x); napi_get_value_double(env, a[3], &y);
  NSView* v = (__bridge NSView*)*(void**)p; NSWindow* w = v.window; NSString* out = @"no window";
  if (w) {
    NSPoint at = NSMakePoint(x, w.frame.size.height - y);
    NSEventType t = kind == 0 ? NSEventTypeLeftMouseDown : kind == 1 ? NSEventTypeLeftMouseUp : NSEventTypeLeftMouseDragged;
    NSEvent* e = [NSEvent mouseEventWithType:t location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:w.windowNumber context:nil eventNumber:1 clickCount:1 pressure:kind == 1 ? 0 : 1];
    out = w.ignoresMouseEvents ? @"passes" : @"ok"; // (a window that lets clicks pass would never get this one)
    [NSApp postEvent:e atStart:NO];
  }
  napi_value r; napi_create_string_utf8(env, out.UTF8String, (size_t)-1, &r); return r;
}
__attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  napi_value f; napi_create_function(env, "tap", (size_t)-1, Tap, nullptr, &f); napi_set_named_property(env, exports, "tap", f); return exports;
}
}
