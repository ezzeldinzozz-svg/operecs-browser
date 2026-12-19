// Moves the Mac's pointer, clicks, scrolls and types, for the phone remote (lib/pointer.js).
// Reads one command per line from its parent and ends when the parent closes the pipe:
//   m <dx> <dy>      move by points        c <l|r>   click        s <dx> <dy>  scroll by points
//   k <key code>     press a key           t <hex>   type UTF-16 text, four hex digits a unit
// macOS only lets it act once the user allows Operecs in Privacy & Security -> Accessibility.
// With --check it posts nothing and answers each command with what it understood (tests).

#include <ApplicationServices/ApplicationServices.h>
#include <stdio.h>
#include <string.h>

static bool check = false;

static CGPoint where(void) {
  CGEventRef e = CGEventCreate(NULL);
  CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}

static void post(CGEventRef e) {
  if (!e) return;
  if (!check) CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
}

// the pointer stays on a screen
static CGPoint onScreen(CGPoint from, CGPoint to) {
  CGDirectDisplayID id;
  uint32_t n = 0;
  if (CGGetDisplaysWithPoint(to, 1, &id, &n) == kCGErrorSuccess && n) return to;
  if (CGGetDisplaysWithPoint(from, 1, &id, &n) != kCGErrorSuccess || !n) id = CGMainDisplayID();
  CGRect b = CGDisplayBounds(id);
  to.x = fmax(b.origin.x, fmin(b.origin.x + b.size.width - 1, to.x));
  to.y = fmax(b.origin.y, fmin(b.origin.y + b.size.height - 1, to.y));
  return to;
}

int main(int argc, char **argv) {
  check = argc > 1 && !strcmp(argv[1], "--check");
  setvbuf(stdout, NULL, _IOLBF, 0);
  char line[4096];
  while (fgets(line, sizeof line, stdin)) {
    double x = 0, y = 0;
    int key = 0;
    char b = 0;
    if (sscanf(line, "m %lf %lf", &x, &y) == 2) {
      CGPoint from = where();
      CGPoint to = onScreen(from, CGPointMake(from.x + x, from.y + y));
      post(CGEventCreateMouseEvent(NULL, kCGEventMouseMoved, to, kCGMouseButtonLeft));
      if (check) printf("move %.0f %.0f\n", x, y);
    } else if (sscanf(line, "c %c", &b) == 1 && (b == 'l' || b == 'r')) {
      CGPoint p = where();
      CGMouseButton button = b == 'r' ? kCGMouseButtonRight : kCGMouseButtonLeft;
      post(CGEventCreateMouseEvent(NULL, b == 'r' ? kCGEventRightMouseDown : kCGEventLeftMouseDown, p, button));
      post(CGEventCreateMouseEvent(NULL, b == 'r' ? kCGEventRightMouseUp : kCGEventLeftMouseUp, p, button));
      if (check) printf("click %c\n", b);
    } else if (sscanf(line, "s %lf %lf", &x, &y) == 2) {
      post(CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 2, (int32_t)y, (int32_t)x));
      if (check) printf("scroll %.0f %.0f\n", x, y);
    } else if (sscanf(line, "k %d", &key) == 1 && key >= 0 && key < 128) {
      post(CGEventCreateKeyboardEvent(NULL, (CGKeyCode)key, true));
      post(CGEventCreateKeyboardEvent(NULL, (CGKeyCode)key, false));
      if (check) printf("key %d\n", key);
    } else if (line[0] == 't' && line[1] == ' ') {
      // a keyboard event carries up to 20 units
      UniChar unit[20];
      int n = 0, total = 0;
      for (char *p = line + 2;; p += 4) {
        unsigned v = 0;
        bool more = strlen(p) >= 4 && sscanf(p, "%4x", &v) == 1;
        if (more) unit[n++] = (UniChar)v, total++;
        // never between the two halves of one character
        if (n && (!more || n == 20 || (n == 19 && v < 0xD800))) {
          for (int down = 1; down >= 0; down--) {
            CGEventRef e = CGEventCreateKeyboardEvent(NULL, 0, down);
            CGEventSetFlags(e, 0);
            CGEventKeyboardSetUnicodeString(e, n, unit);
            post(e);
          }
          n = 0;
        }
        if (!more) break;
      }
      if (check) printf("type %d\n", total);
    }
  }
  return 0;
}
