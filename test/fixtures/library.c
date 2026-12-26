// What the tests read: a DLL with some of everything, that needs no SDK. See build.sh.
typedef unsigned int u32;

__declspec(dllimport) int host_add(int a, int b); // HOST.dll's, by name
__declspec(dllimport) int host_seventh(int a);    // HOST.dll's, by ordinal
__declspec(dllimport) int late_double(int a);     // LATE.dll's, delayed

int counter = 5;
int *pointer = &counter; // An address: it has to be relocated.
int zeros[2048];         // These the file doesn't have.

int add(int a, int b) { return a + b; }
int next(void) { return ++*pointer; }
int hidden(void) { return 42; }

int sum(const int *values, int count) {
  int total = 0;
  for (int n = 0; n < count; n++)
    total += values[n];
  return total;
}

int call_host(int a, int b) { return host_add(a, b) + host_seventh(a); }
int call_late(int a) { return late_double(a) + 1; }

// What the C runtime would have.
int _fltused;
void *__stdcall __delayLoadHelper2(const void *descriptor, void **slot) {
  return 0;
}

static char template[] = "each thread's";
static u32 tls_index;
static void __stdcall on_thread(void *module, u32 reason, void *reserved) {
  zeros[0] = reason;
}
static void(__stdcall *callbacks[])(void *, u32, void *) = {on_thread, 0};

const struct {
  void *start, *end;
  u32 *index;
  void *callbacks;
  u32 zeros, characteristics;
} _tls_used = {template,  template + sizeof template,
               &tls_index, callbacks,
               16,        4 << 20};

int __stdcall DllMain(void *module, u32 reason, void *reserved) { return 1; }
