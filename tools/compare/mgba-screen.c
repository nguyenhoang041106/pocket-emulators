/* Lets mGBA's Game Boy (libmgba, MPL 2.0) run a file and writes the pictures
 * that it shows, so that our own can be compared with them. The "game" is a
 * test program that screen.mjs makes up.
 *
 * Usage: mgba-screen file.gb pictures > output
 * The output has 160 * 144 bytes for each picture, a shade from 0 to 3 for each dot.
 */
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gb/core.h>
#include <mgba/internal/gb/gb.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <stdlib.h>

static void quiet(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger; (void) category; (void) level; (void) format; (void) args;
}

int main(int argc, char** argv) {
	static struct mLogger logger = { .log = quiet };
	static color_t pixels[256 * 256];
	if (argc < 3) return 2;
	mLogSetDefaultLogger(&logger);
	FILE* file = fopen(argv[1], "rb");
	fseek(file, 0, SEEK_END);
	size_t size = ftell(file);
	rewind(file);
	void* rom = malloc(size);
	if (fread(rom, 1, size, file) != size) return 2;
	fclose(file);

	struct mCore* core = GBCoreCreate();
	core->init(core);
	mCoreInitConfig(core, NULL);
	mCoreConfigSetValue(&core->config, "gb.model", "DMG");
	core->loadConfig(core, &core->config);
	core->setVideoBuffer(core, pixels, 256);
	if (!core->loadROM(core, VFileFromConstMemory(rom, size))) return 3;
	core->reset(core);

	for (int i = atoi(argv[2]); i > 0; i--) {
		core->runFrame(core);
		for (int y = 0; y < 144; y++) {
			for (int x = 0; x < 160; x++) {
				/* The greys are f8, a8, 50 and 00, as far as their size in memory allows. */
				unsigned red = pixels[y * 256 + x] & 0xff;
				putchar(red > 0xd0 ? 0 : red > 0x80 ? 1 : red > 0x28 ? 2 : 3);
			}
		}
	}
	return 0;
}
