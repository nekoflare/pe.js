// An EXE that needs library.c's DLL.
__declspec(dllimport) int add(int a, int b);

int start(void) { return add(40, 2); }
