// https://github.com/react-native-community/cli/blob/main/docs/dependencies.md
// iOS builds through NitroWebRTCNoiseSuppression.podspec (CocoaPods autolinking); Android through android/build.gradle.

module.exports = {
  dependency: {
    platforms: {
      /**
       * @type {import('@react-native-community/cli-types').IOSDependencyParams}
       */
      ios: {},
      /**
       * @type {import('@react-native-community/cli-types').AndroidDependencyParams}
       */
      android: {},
    },
  },
}
