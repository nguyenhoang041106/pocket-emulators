/* Lets mGBA's Game Boy (libmgba, MPL 2.0) run files, each with a save file, and
 * prints what each one leaves in the memory at c000 to c0ff, so that our own
 * save files can be compared with those of mGBA, which stores its own version
 * in the same place. The "games" are test programs that battery.mjs makes up;
 * each ends by writing a5 to c0ff.
 *
 * Usage: mgba-battery < list
 * The list has a line for each file: its path, the path of the save file and
 * the time of day, in seconds since 1970.
 */
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gb/core.h>
#include <mgba-util/vfs.h>
#include <stdio.h>

static void quiet(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger; (void) category; (void) level; (void) format; (void) args;
}

static int run(const char* path, const char* save, long long now) {
	static color_t pixels[256 * 256];
	struct mCore* core = GBCoreCreate();
	core->init(core);
	mCoreInitConfig(core, NULL);
	mCoreConfigSetValue(&core->config, "gb.model", "DMG");
	core->loadConfig(core, &core->config);
	core->setVideoBuffer(core, pixels, 256);
	core->rtc.override = RTC_FIXED;
	core->rtc.value = now * 1000;
	if (!core->loadROM(core, VFileOpen(path, O_RDONLY)) || !core->loadSave(core, VFileOpen(save, O_RDWR))) return 3;
	core->reset(core);
	for (int i = 0; i < 100000 && core->busRead8(core, 0xc0ff) != 0xa5; i++) core->step(core);
	for (unsigned address = 0xc000; address < 0xc100; address++) putchar(core->busRead8(core, address));
	/* mGBA stores what has changed only after a while. */
	for (int i = 0; i < 100; i++) core->runFrame(core);
	mCoreConfigDeinit(&core->config);
	core->deinit(core);
	return 0;
}

int main(void) {
	static struct mLogger logger = { .log = quiet };
	char path[1000], save[1000];
	long long now;
	mLogSetDefaultLogger(&logger);
	while (scanf("%999s %999s %lld", path, save, &now) == 3) {
		int result = run(path, save, now);
		if (result) return result;
	}
	return 0;
}
