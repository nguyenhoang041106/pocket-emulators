/* Lets mGBA (libmgba, MPL 2.0) run a file on a Game Boy or a Game Boy Color, and
 * writes down where that has led. The "game" is a test program that one of the
 * scripts here makes up, and it leaves its findings in the memory.
 *
 * Usage: mgba-run DMG|CGB frames file.gb... > output
 * For each file: the last picture, 160 * 144 colours of two bytes, five bits
 * each for red, green and blue; then the 32 KB of the memory from c000 on, the
 * banks one after the other (8 KB and nothing more on the first Game Boy).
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
	if (argc < 4) return 2;
	mLogSetDefaultLogger(&logger);
	for (int n = 3; n < argc; n++) {
		FILE* file = fopen(argv[n], "rb");
		if (!file) return 2;
		fseek(file, 0, SEEK_END);
		size_t size = ftell(file);
		rewind(file);
		void* rom = malloc(size);
		if (fread(rom, 1, size, file) != size) return 2;
		fclose(file);

		struct mCore* core = GBCoreCreate();
		core->init(core);
		mCoreInitConfig(core, NULL);
		mCoreConfigSetValue(&core->config, "gb.model", argv[1]);
		mCoreConfigSetValue(&core->config, "cgb.model", argv[1]);
		mCoreConfigSetValue(&core->config, "cgb.hybridModel", argv[1]);
		core->loadConfig(core, &core->config);
		core->setVideoBuffer(core, pixels, 256);
		if (!core->loadROM(core, VFileFromConstMemory(rom, size))) return 3;
		core->reset(core);
		for (int i = atoi(argv[2]); i > 0; i--) core->runFrame(core);

		for (int y = 0; y < 144; y++) {
			for (int x = 0; x < 160; x++) {
				unsigned color = pixels[y * 256 + x];
				unsigned out = ((color >> 3) & 0x1f) | (((color >> 11) & 0x1f) << 5) | (((color >> 19) & 0x1f) << 10);
				putchar(out & 0xff);
				putchar(out >> 8);
			}
		}
		struct GB* gb = core->board;
		fwrite(gb->memory.wram, 1, 0x8000, stdout);
		core->deinit(core);
		free(rom);
	}
	return 0;
}
