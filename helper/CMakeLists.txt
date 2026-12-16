# viture-pose-helper for Windows (x64) — MSVC (Visual Studio 2022 Build Tools) or MinGW-w64.
# On macOS use the Makefile instead (it also builds the display and camera helpers,
# which are macOS-only). Easiest from the repository root:  npm run helper
#
# By hand:
#   cmake -S helper -B helper/build-cmake -DSDK_DIR=C:/path/to/viture-sdk
#   cmake --build helper/build-cmake --config Release
#
# SDK_DIR must contain include/ (viture_glasses_provider.h ...) and the Windows
# libraries: glasses.lib (import library, for MSVC) or glasses.dll / libglasses.dll
# (MinGW links the DLL directly), in one of the folders searched below. Every DLL
# in that folder (glasses and what it loads, e.g. carina_vio) is copied next to
# the .exe, in helper/build/.

cmake_minimum_required(VERSION 3.20)
project(viture_helper C)

set(VOW_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/..")
if(NOT SDK_DIR)
  if(EXISTS "${VOW_ROOT}/vendor/viture-sdk/include/viture_glasses_provider.h")
    set(SDK_DIR "${VOW_ROOT}/vendor/viture-sdk")
  else()
    set(SDK_DIR "${VOW_ROOT}")
  endif()
endif()
set(SDK_DIR "${SDK_DIR}" CACHE PATH "VITURE glasses SDK (include/ and the Windows libraries)")

if(NOT EXISTS "${SDK_DIR}/include/viture_glasses_provider.h")
  message(FATAL_ERROR "VITURE SDK headers not found in ${SDK_DIR}/include (pass -DSDK_DIR=...)")
endif()

set(_lib_dirs x64 x86_64 win64 windows windows/x64 win/x64 lib lib/x64 bin bin/x64 .)
if(MINGW)
  # MinGW links a DLL directly when there is no import library.
  list(APPEND CMAKE_FIND_LIBRARY_SUFFIXES .dll)
endif()
find_library(GLASSES_LIB NAMES glasses libglasses PATHS "${SDK_DIR}" PATH_SUFFIXES ${_lib_dirs} NO_DEFAULT_PATH)
if(NOT GLASSES_LIB)
  message(FATAL_ERROR "The SDK's Windows library (glasses.lib / glasses.dll) was not found under ${SDK_DIR} (looked in: ${_lib_dirs})")
endif()
get_filename_component(GLASSES_DIR "${GLASSES_LIB}" DIRECTORY)
file(GLOB SDK_DLLS "${GLASSES_DIR}/*.dll")
if(NOT SDK_DLLS)
  # An import library in lib/ and the DLLs in bin/ (a common layout).
  foreach(d bin bin/x64 x64 .)
    file(GLOB _dlls "${SDK_DIR}/${d}/*.dll")
    list(APPEND SDK_DLLS ${_dlls})
  endforeach()
endif()
message(STATUS "VITURE SDK: ${SDK_DIR}; library ${GLASSES_LIB}; DLLs: ${SDK_DLLS}")

# Put the .exe in helper/build/ for every configuration, where the app looks for it.
set(OUT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/build")
foreach(cfg "" _DEBUG _RELEASE _RELWITHDEBINFO _MINSIZEREL)
  set(CMAKE_RUNTIME_OUTPUT_DIRECTORY${cfg} "${OUT_DIR}")
endforeach()

add_executable(viture-pose-helper src/main.c src/usb_enum_win.c)
set_property(TARGET viture-pose-helper PROPERTY C_STANDARD 11)
target_include_directories(viture-pose-helper PRIVATE "${SDK_DIR}/include" src)
target_compile_definitions(viture-pose-helper PRIVATE _CRT_SECURE_NO_WARNINGS WIN32_LEAN_AND_MEAN)
target_link_libraries(viture-pose-helper PRIVATE "${GLASSES_LIB}" setupapi)
if(MSVC)
  target_compile_options(viture-pose-helper PRIVATE /W3 /utf-8)
else()
  target_compile_options(viture-pose-helper PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)
  # No dependency on the MinGW runtime DLLs next to the .exe.
  target_link_options(viture-pose-helper PRIVATE -static)
endif()

foreach(dll ${SDK_DLLS})
  add_custom_command(TARGET viture-pose-helper POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_if_different "${dll}" "${OUT_DIR}")
endforeach()
