/* Lets mGBA's Game Boy (libmgba, MPL 2.0) run files and prints what each one
 * leaves in the memory at c000 to dfff, so that our own timer, interrupts and
 * buttons can be compared with them. The "games" are test programs that
 * interrupts.mjs makes up; each ends by writing a5 to the last of these places.
 *
 * Usage: mgba-interrupts < list
 * The list has a line for each file: its path and the buttons that are held, a
 * number with a bit for a, b, select, start, right, left, up and down.
 * The output has 8192 bytes for each file, all 0 if its program hangs.
 */
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gb/core.h>
#include <mgba/internal/gb/gb.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>
#include <unistd.h>

static void quiet(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger; (void) category; (void) level; (void) format; (void) args;
}

static int run(const char* path, unsigned keys) {
	static color_t pixels[256 * 256];
	struct mCore* core = GBCoreCreate();
	core->init(core);
	mCoreInitConfig(core, NULL);
	mCoreConfigSetValue(&core->config, "gb.model", "DMG");
	mCoreConfigSetIntValue(&core->config, "allowOpposingDirections", 1);
	core->loadConfig(core, &core->config);
	core->setVideoBuffer(core, pixels, 256);
	if (!core->loadROM(core, VFileOpen(path, O_RDONLY))) return 3;
	core->reset(core);
	((struct GB*) core->board)->allowOpposingDirections = true;
	core->setKeys(core, keys);
	for (int i = 0; i < 400000 && core->busRead8(core, 0xdfff) != 0xa5; i++) core->step(core);
	for (unsigned address = 0xc000; address < 0xe000; address++) putchar(core->busRead8(core, address));
	mCoreConfigDeinit(&core->config);
	core->deinit(core);
	return 0;
}

int main(void) {
	static struct mLogger logger = { .log = quiet };
	char path[1000];
	unsigned keys;
	mLogSetDefaultLogger(&logger);
	while (scanf("%999s %u", path, &keys) == 2) {
		/* Each program gets a process of its own: when nothing can wake the processor, mGBA never comes back. */
		int status;
		pid_t child = fork();
		if (child < 0) return 5;
		if (child == 0) {
			alarm(1);
			int result = run(path, keys);
			fflush(stdout);
			_exit(result);
		}
		waitpid(child, &status, 0);
		if (WIFSIGNALED(status)) for (int i = 0; i < 0x2000; i++) putchar(0);
		else if (WEXITSTATUS(status)) return WEXITSTATUS(status);
		fflush(stdout);
	}
	return 0;
}
